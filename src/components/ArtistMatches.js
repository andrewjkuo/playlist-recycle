import { useMemo } from 'react'

// Record why an artist qualifies so generation and the explanation use the same matches.
// A null source means the listener explicitly selected the genre.
export function matchArtists(genres, keepArt, keepGen, threshold) {
  const genreSources = new Map(keepGen.map(genre => [genre, new Set([null])]))
  const sources = new Map(keepArt.map(id => [id, new Set([id])]))
  for (const row of genres) {
    if (sources.has(row.id) && row.genre_count <= threshold) {
      if (!genreSources.has(row.genre)) genreSources.set(row.genre, new Set())
      genreSources.get(row.genre).add(row.id)
    }
  }
  for (const {id, genre} of genres) {
    const matches = genreSources.get(genre)
    if (!matches) continue
    if (!sources.has(id)) sources.set(id, new Set())
    for (const seed of matches) sources.get(id).add(seed)
  }
  return sources
}

function songs(n) {
  return n + (n === 1 ? ' song' : ' songs')
}

export default function ArtistMatches({artists, tagsById, keepArt, keepGen, threshold, sources, tracks}) {
  const peersByTag = useMemo(() => {
    const groups = new Map()
    for (const artist of artists) {
      for (const tag of tagsById.get(artist.id) || []) {
        if (!groups.has(tag)) groups.set(tag, [])
        groups.get(tag).push(artist)
      }
    }
    return groups
  }, [artists, tagsById])

  const counts = new Map(keepArt.map(id => [id, {own: 0, related: 0, unique: 0}]))
  for (const track of tracks) {
    const origins = new Set()
    for (const artist of track.artists) {
      for (const id of sources.get(artist.id) || []) origins.add(id)
    }
    for (const id of origins) {
      if (id === null) continue
      const tally = counts.get(id)
      if (track.artists.some(artist => artist.id === id)) tally.own++
      else tally.related++
      if (origins.size === 1) tally.unique++
    }
  }

  return <section aria-label="Artist matches">
    <h4>What each artist brings in</h4>
    {artists.filter(artist => counts.has(artist.id)).map(({id, name}) => {
      const tags = tagsById.get(id)
      const tally = counts.get(id)
      return <div key={id}>
        <strong>{name}</strong>
        <p>{songs(tally.own)} featuring {name} and {songs(tally.related)} by other artists match your current settings.
          {' '}{songs(tally.unique)} from this selection alone.</p>
        {tags == null ? <p>Artist details unavailable.</p> : !tags.length ? <p>Spotify returned no genre tags.</p> :
          <ul>{tags.map(tag => {
            const peers = peersByTag.get(tag).filter(artist => artist.id !== id)
            let status = 'Included at this slider setting'
            if (!peers.length) status = 'No other imported artist shares this tag'
            else if (peers.length + 1 > threshold) status = 'Above the current slider cutoff'
            if (keepGen.includes(tag)) status += ' · manually selected'
            return <li key={tag}><b>{tag}</b> · {status}
              {peers.length > 0 && <details><summary>{peers.length} other {peers.length === 1 ? 'artist' : 'artists'}</summary>
                {peers.map(peer => peer.name).sort().join(', ')}
              </details>}
            </li>
          })}</ul>}
      </div>
    })}
  </section>
}
