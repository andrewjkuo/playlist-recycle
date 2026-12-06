import { createPlaylist, getGenres, getTracks } from './spotify'

const originalFetch = global.fetch
afterEach(() => { global.fetch = originalFetch })

function response(data, status = 200, retryAfter = null) {
  return {ok: status >= 200 && status < 300, status, headers: {get: () => retryAfter}, json: async () => data}
}
const artist = i => ({id: 'a' + i, name: 'Artist ' + i})
const track = i => ({type: 'track', id: String(i), name: 'Song ' + i, artists: [artist(i % 1000)],
  album: {name: 'Album', release_date: '1999-06-01'}, explicit: false})
const progress = () => {}

test('imports 8,000 songs and gets genres for 1,000 distinct artists in 20 requests', async () => {
  const pages = []
  const batches = []
  global.fetch = jest.fn(async url => {
    const {pathname, searchParams} = new URL(url)
    if (pathname.endsWith('/items')) {
      const offset = Number(searchParams.get('offset'))
      pages.push(offset)
      const nextPage = new URL(url)
      nextPage.searchParams.set('offset', offset + 50)
      return response({items: Array.from({length: 50}, (_, i) => ({item: track(offset + i)})),
        next: offset + 50 < 8000 ? nextPage.href : null})
    }
    expect(pathname).toBe('/v1/artists')
    const ids = searchParams.get('ids').split(',')
    batches.push(ids)
    return response({artists: ids.map(id => ({id, genres: ['rock', 'rock', id]}))})
  })
  const library = await getTracks('token', ['p'], progress)
  const result = await getGenres('token', library.artists, new Map(), progress)
  expect(library.tracks).toHaveLength(8000)
  expect(library.artists).toHaveLength(1000)
  expect(pages).toHaveLength(160)
  expect(batches.map(batch => batch.length)).toEqual(Array(20).fill(50))
  expect(result.genres).toHaveLength(1000)
  expect(result.genres.every(row => row.genre === 'rock' && row.genre_count === 1000)).toBe(true)
})

test('reads the legacy track shape and skips episodes, local tracks, duplicates and unavailable entries', async () => {
  global.fetch = jest.fn()
    .mockResolvedValueOnce(response({}, 403))
    .mockResolvedValueOnce(response({items: [{track: track(0)}, {track: track(0)}, {track: null},
      {is_local: true, track: track(1)}, {track: {...track(2), type: 'episode'}}], next: null}))
  const library = await getTracks('token', ['old'], progress)
  expect(library.tracks.map(t => t.id)).toEqual(['0'])
  expect(global.fetch.mock.calls[1][0]).toContain('/tracks?')
})

test('uses singles only after a definitive batch refusal and reports unavailable artists', async () => {
  const status = jest.fn()
  global.fetch = jest.fn()
    .mockResolvedValueOnce(response({}, 403))
    .mockResolvedValueOnce(response({...artist(1), genres: []}))
    .mockResolvedValueOnce(response({}, 404))
  const result = await getGenres('token', [artist(1), artist(2)], new Map(), status)
  expect(global.fetch.mock.calls.slice(1).map(([url]) => new URL(url).pathname)).toEqual(['/v1/artists/a1', '/v1/artists/a2'])
  expect(status).toHaveBeenCalledWith(expect.stringContaining('individually'))
  expect(result).toEqual({genres: [], unavailable: 1})
})

test('retains completed batches on failure and respects a long Retry-After without flooding Spotify', async () => {
  const artists = Array.from({length: 51}, (_, i) => artist(i))
  const done = new Map()
  global.fetch = jest.fn()
    .mockResolvedValueOnce(response({artists: artists.slice(0, 50).map(a => ({...a, genres: ['punk']}))}))
    .mockResolvedValueOnce(response({}, 429, '3600'))
    .mockResolvedValueOnce(response({artists: [{...artist(50), genres: ['punk']}]}))
  await expect(getGenres('token', artists, done, progress)).rejects.toThrow(/429.*3600/)
  expect(done.size).toBe(50)
  const retry = await getGenres('token', artists, done, progress)
  expect(global.fetch.mock.calls[2][0]).toMatch(/ids=a50$/)
  expect(retry.genres[0].genre_count).toBe(51)
})

test('a successful HTTP status with missing genre metadata is a visible error', async () => {
  global.fetch = jest.fn().mockResolvedValue(response({artists: [artist(0)]}))
  await expect(getGenres('token', [artist(0)], new Map(), progress)).rejects.toThrow(/expected genre data/)
})

test('reports a partial export and preserves batch order', async () => {
  global.fetch = jest.fn().mockResolvedValueOnce(response({id: 'new'}, 201))
    .mockResolvedValueOnce(response({})).mockResolvedValueOnce(response({}, 500))
  await expect(createPlaylist('token', Array.from({length: 101}, (_, i) => track(i)), 'Mix', ''))
    .rejects.toThrow(/Confirmed 100 of 101/)
  expect(JSON.parse(global.fetch.mock.calls[2][1].body).uris).toEqual(['spotify:track:100'])
})
