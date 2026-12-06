const API_BASE_URL = 'https://api.spotify.com/v1'
const PAGE_SIZE = 50

async function spotifyFetch(token, path, {method = 'GET', body, signal, onWait} = {}) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(API_BASE_URL + path, {
      method, signal,
      headers: {
        Authorization: 'Bearer ' + token,
        ...(body && {'Content-Type': 'application/json'})
      },
      body: body && JSON.stringify(body)
    })
    if (response.ok) {
      return response.status === 204 ? null : response.json()
    }

    const detail = await response.json().catch(() => ({}))
    const seconds = Math.max(1, Number(response.headers.get('Retry-After')) || 1)
    if (response.status === 429 && attempt < 3 && seconds <= 30 &&
        detail.error?.reason !== 'QUOTA_EXCEEDED') {
      onWait?.('Spotify is rate-limiting requests. Retrying in ' + seconds + ' seconds.')
      await new Promise(resolve => setTimeout(resolve, seconds * 1000))
      if (signal?.aborted) throw new DOMException('Import cancelled', 'AbortError')
      continue
    }

    let message = detail.error?.message || response.statusText || 'Request failed'
    if (response.status === 429) message += '. Spotify asks that you wait at least ' + seconds + ' seconds before retrying'
    if (response.status === 401) message += '. Reconnect to Spotify from the home page'
    const error = new Error('Spotify (' + response.status + '): ' + message)
    error.status = response.status
    throw error
  }
}

// Some older Spotify apps still require the /tracks route. Only switch after
// a definitive refusal, never after an ambiguous network or write failure.
function canUseLegacyRoute(error) {
  return error.status === 403 || error.status === 404 || error.status === 405
}

export function getProfile(token) {
  return spotifyFetch(token, '/me')
}

function nextOffset(page, offset) {
  if (!page.next) return null
  const next = new URL(page.next).searchParams.get('offset')
  if (next === null || !Number.isSafeInteger(Number(next)) || Number(next) <= offset) {
    throw new Error('Spotify returned an invalid next page. Please retry the import.')
  }
  return Number(next)
}

export async function getPlaylists(token) {
  const playlists = []
  let offset = 0
  do {
    const page = await spotifyFetch(token, '/me/playlists?limit=' + PAGE_SIZE + '&offset=' + offset)
    playlists.push(...page.items.filter(Boolean))
    offset = nextOffset(page, offset)
  } while (offset !== null)
  return playlists
}

function readTrack(entry) {
  const track = entry?.item ?? entry?.track
  if (!track?.id || entry.is_local || track.is_local || track.type !== 'track' || track.is_playable === false) return null
  const artists = track.artists?.filter(artist => artist?.id)
  if (!artists?.length) return null
  const year = track.album?.release_date?.match(/^\d{4}/)
  return {
    id: track.id, name: track.name, artists,
    album: track.album?.name,
    release_date: year ? Number(year[0]) : null,
    explicit: track.explicit
  }
}

export async function getTracks(token, playlistIds, onProgress, signal) {
  const tracks = new Map()
  const artists = new Map()
  let scanned = 0

  for (const [index, id] of playlistIds.entries()) {
    let route = 'items'
    let field
    let offset = 0
    do {
      const query = new URLSearchParams({limit: PAGE_SIZE, offset})
      // Detect the response shape on the first page, then request only the fields we use.
      if (field) query.set('fields', 'next,items(is_local,' + field + '(id,type,name,is_local,is_playable,artists(id,name),album(name,release_date),explicit))')
      const path = '/playlists/' + encodeURIComponent(id) + '/'
      let page
      try {
        page = await spotifyFetch(token, path + route + '?' + query, {signal, onWait: onProgress})
      } catch (error) {
        if (offset !== 0 || route !== 'items' || !canUseLegacyRoute(error)) throw error
        route = 'tracks'
        page = await spotifyFetch(token, path + route + '?' + query, {signal, onWait: onProgress})
      }
      for (const entry of page.items) {
        if (entry && !('item' in entry || 'track' in entry)) {
          throw new Error('Spotify returned playlist entries without track details.')
        }
        if (!field && entry) field = 'item' in entry ? 'item' : 'track'
        const track = readTrack(entry)
        if (track && !tracks.has(track.id)) {
          tracks.set(track.id, track)
          for (const artist of track.artists) artists.set(artist.id, artist)
        }
      }
      scanned += page.items.length
      onProgress('Read ' + scanned.toLocaleString() + ' entries · playlist ' + (index + 1) + ' of ' + playlistIds.length)
      offset = nextOffset(page, offset)
    } while (offset !== null)
  }
  return {tracks: [...tracks.values()], artists: [...artists.values()]}
}

// The map belongs to one import. Retrying a failed lookup resumes at the missing IDs.
export async function getGenres(token, artists, byId, onProgress, signal) {
  const missing = artists.map(artist => artist.id).filter(id => !byId.has(id))
  let batch = true
  function progress() {
    const mode = batch ? 'in batches' : 'individually (Spotify declined batch access)'
    onProgress('Checking artists ' + mode + ' · ' + byId.size.toLocaleString() + ' of ' + artists.length.toLocaleString())
  }
  progress()
  for (let i = 0; i < missing.length;) {
    const ids = missing.slice(i, i + (batch ? PAGE_SIZE : 1))
    let rows
    if (batch) {
      try {
        const data = await spotifyFetch(token, '/artists?ids=' + ids.join(','), {signal, onWait: onProgress})
        rows = data.artists
      } catch (error) {
        if (!canUseLegacyRoute(error)) throw error
        batch = false
        progress()
        continue
      }
    } else {
      try {
        rows = [await spotifyFetch(token, '/artists/' + ids[0], {signal, onWait: onProgress})]
      } catch (error) {
        if (error.status !== 404) throw error
        rows = [null]
      }
    }
    if (!Array.isArray(rows) || rows.length !== ids.length) {
      throw new Error('Spotify returned an incomplete artist response.')
    }
    rows.forEach((artist, index) => {
      if (artist !== null && (artist.id !== ids[index] || !Array.isArray(artist.genres))) {
        throw new Error('Spotify returned an artist without the expected genre data.')
      }
      byId.set(ids[index], artist && [...new Set(artist.genres)])
    })
    i += ids.length
    progress()
  }

  const counts = new Map()
  for (const tags of byId.values()) {
    for (const tag of tags || []) counts.set(tag, (counts.get(tag) || 0) + 1)
  }
  const genres = []
  let unavailable = 0
  for (const {id, name} of artists) {
    const tags = byId.get(id)
    if (tags === null) unavailable++
    for (const genre of tags || []) {
      const genre_count = counts.get(genre)
      if (genre_count > 1) genres.push({id, name, genre, genre_count})
    }
  }
  return {genres, unavailable}
}

export async function createPlaylist(token, tracks, name, description) {
  const playlist = await spotifyFetch(token, '/me/playlists', {method: 'POST', body: {name, description, public: true}})
  let route = 'items'
  let added = 0
  try {
    while (added < tracks.length) {
      const batch = tracks.slice(added, added + 100)
      const options = {method: 'POST', body: {uris: batch.map(track => 'spotify:track:' + track.id)}}
      const path = '/playlists/' + playlist.id + '/'
      try {
        await spotifyFetch(token, path + route, options)
      } catch (error) {
        if (added || !canUseLegacyRoute(error)) throw error
        route = 'tracks'
        await spotifyFetch(token, path + route, options)
      }
      added += batch.length
    }
  } catch (error) {
    throw new Error('Spotify created “' + name + '”. Confirmed ' + added + ' of ' + tracks.length +
      ' tracks. Check that playlist before exporting again. ' + error.message)
  }
}
