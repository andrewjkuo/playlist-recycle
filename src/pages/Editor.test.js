import { act, fireEvent, render, screen, within } from '@testing-library/react'
import Editor from './Editor'
import { getGenres, getProfile, getTracks } from '../services/spotify'

jest.mock('../services/spotify')

test('waits for complete genre data, explains errors and retries without importing tracks again', async () => {
  const artists = [{id: 'a', name: 'A'}, {id: 'b', name: 'B'}]
  const tracks = artists.map(artist => ({id: artist.id, artists: [artist], name: 'Song ' + artist.name,
    album: 'Album', release_date: 2000, explicit: false}))
  getProfile.mockResolvedValue({display_name: 'Listener', images: []})
  getTracks.mockResolvedValue({artists, tracks})
  let finish
  getGenres.mockImplementationOnce((token, artists, byId, onProgress) => {
    onProgress('Checking artists in batches · 0 of 2')
    return new Promise((resolve, reject) => {finish = reject})
  }).mockResolvedValueOnce({genres: [], unavailable: 0})
  render(<Editor code="token" playlistIds={['playlist']} />)
  expect(await screen.findByText(/Checking artists in batches/)).toBeInTheDocument()
  expect(screen.queryByText('Generate Playlist')).toBeNull()
  await act(async () => finish(new Error('Spotify unavailable')))
  expect(screen.getByRole('alert')).toHaveTextContent(/Spotify unavailable/)
  fireEvent.click(screen.getByText('Retry remaining artists'))
  expect(await screen.findByText(/No genre was shared/)).toBeInTheDocument()
  expect(getTracks).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', {name: 'Generate Playlist'}))
  expect(screen.getByText('New Playlist - 2 Tracks')).toBeInTheDocument()
})

test('a seed expands to artists sharing a qualifying genre and excludes overly common genres', async () => {
  const artists = ['Seed', 'Match', 'Other', 'Unrelated'].map(id => ({id, name: id}))
  const tracks = artists.map(artist => ({id: artist.id, name: artist.name + ' song',
    artists: [artist], release_date: 1999, explicit: false}))
  getProfile.mockResolvedValue({display_name: 'Listener', images: []})
  getTracks.mockResolvedValue({tracks, artists})
  const genres = [
    ...artists.slice(0, 2).map(a => ({...a, genre: 'garage punk', genre_count: 2})),
    ...artists.slice(0, 3).map(a => ({...a, genre: 'rock', genre_count: 3}))
  ]
  getGenres.mockResolvedValueOnce({genres, unavailable: 0})
  render(<Editor code="token" playlistIds={['p']} />)
  const select = await screen.findByRole('combobox', {name: 'Artists'})
  fireEvent.keyDown(select, {key: 'ArrowDown'})
  fireEvent.click(screen.getByText('Seed', {exact: true}))
  fireEvent.click(screen.getByText('Generate Playlist'))
  expect(screen.getByText('Seed song')).toBeInTheDocument()
  expect(screen.getByText('Match song')).toBeInTheDocument()
  expect(screen.queryByText('Other song')).toBeNull()
  expect(screen.queryByText('Unrelated song')).toBeNull()
})


test('explains missing, unique and shared tags and attributes tracks at the current threshold', async () => {
  const artists = ['First', 'Second', 'Peer', 'Untagged', 'Unavailable', 'Solo'].map(name => ({id: name, name}))
  const tracks = artists.map(artist => ({id: artist.id, name: artist.name + ' song',
    artists: [artist], release_date: 2000, explicit: artist.id === 'Peer'}))
  const tags = [['rock'], ['rock'], ['rock'], [], null, ['rare tag']]
  getProfile.mockResolvedValue({display_name: 'Listener'})
  getTracks.mockResolvedValue({tracks, artists})
  getGenres.mockImplementationOnce(async (_, imported, byId) => {
    imported.forEach((artist, index) => byId.set(artist.id, tags[index]))
    return {genres: artists.slice(0, 3).map(a => ({...a, genre: 'rock', genre_count: 3})), unavailable: 1}
  })
  render(<Editor code="token" playlistIds={['playlist']} />)
  const select = await screen.findByRole('combobox', {name: 'Artists'})
  for (const name of ['First', 'Second', 'Untagged', 'Unavailable', 'Solo']) {
    fireEvent.keyDown(select, {key: 'ArrowDown'})
    fireEvent.click(screen.getByText(name, {selector: '[id*="-option-"]'}))
  }
  const panel = within(screen.getByRole('region', {name: 'Artist matches'}))
  expect(panel.getByText('Spotify returned no genre tags.')).toBeInTheDocument()
  expect(panel.getByText('Artist details unavailable.')).toBeInTheDocument()
  expect(panel.getByText(/No other imported artist shares this tag/)).toBeInTheDocument()
  expect(panel.getAllByText(/Above the current slider cutoff/)).toHaveLength(2)
  fireEvent.change(screen.getByRole('slider'), {target: {value: '20'}})
  expect(panel.getAllByText(/Included at this slider setting/)).toHaveLength(2)
  expect(panel.getByText('Peer, Second')).toBeInTheDocument()
  expect(panel.getByText(/1 song featuring First and 2 songs by other artists.*0 songs from this selection alone/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('checkbox'))
  expect(panel.getByText(/1 song featuring First and 1 song by other artists/)).toBeInTheDocument()
  expect(getGenres).toHaveBeenCalledTimes(1)
})
