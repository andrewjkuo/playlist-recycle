import { useEffect, useState } from 'react'
import { getTracks, getGenres, createPlaylist } from '../services/spotify'
import Settings from '../components/Settings'
import Profile from '../components/Profile'
import Modal from '../components/Modal'

const Editor = ({ playlistIds, code }) => {
  const [library, setLibrary] = useState(null)
  const [result, setResult] = useState(null)
  const [progress, setProgress] = useState('')
  const [importError, setImportError] = useState('')
  const [trackAttempt, setTrackAttempt] = useState(0)
  const [genreAttempt, setGenreAttempt] = useState(0)
  const [outPlay, setOutPlay] = useState(null)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const [previewCount, setPreviewCount] = useState(100)
  const [plTitle, setPlTitle] = useState('')
  const [plDesc, setPlDesc] = useState('')
  // const [plPublic, setPlPublic] = useState(false)
  const [showModal, setShowModal] = useState(false)

  const resetPl = () => {
    setShowModal(false)
    setPlTitle('')
    setPlDesc('')
  }

  useEffect(() => {
    const beforeunload = e => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', beforeunload)
    return () => {
      window.removeEventListener('beforeunload', beforeunload)
    }
  }, [])

  useEffect(() => {
    if (!code || !playlistIds.length || library) return
    const controller = new AbortController()
    const start = performance.now()
    setImportError('')
    setProgress('Reading playlist tracks…')
    async function load() {
      try {
        const data = await getTracks(code, playlistIds, setProgress, controller.signal)
        if (!controller.signal.aborted) {
          setLibrary({...data, byId: new Map(), start, tracksReady: performance.now()})
        }
      } catch (error) {
        if (!controller.signal.aborted) setImportError('Track import stopped. ' + error.message)
      }
    }
    load()
    return () => controller.abort()
  }, [code, playlistIds, trackAttempt, library])

  useEffect(() => {
    if (!library?.tracks.length || result) return
    const controller = new AbortController()
    setImportError('')
    async function load() {
      try {
        const data = await getGenres(code, library.artists, library.byId, setProgress, controller.signal)
        if (!controller.signal.aborted) setResult({...data, finished: performance.now()})
      } catch (error) {
        if (!controller.signal.aborted) {
          setImportError('Genre lookup stopped after ' + library.byId.size + ' of ' +
            library.artists.length + ' artists. ' + error.message)
        }
      }
    }
    load()
    return () => controller.abort()
  }, [code, library, genreAttempt, result])

  async function exportPlaylist() {
    setExporting(true)
    setExportError('')
    try {
      await createPlaylist(code, outPlay, plTitle, plDesc)
      setShowModal(true)
    } catch (error) {
      setExportError(error.message)
    } finally {
      setExporting(false)
    }
  }

  if (!code || !playlistIds.length) return <p><a href="/">Choose playlists to import</a></p>
  function showPlaylist(tracks) {
    setOutPlay(tracks)
    setPreviewCount(100)
    setExportError('')
  }
  const seconds = ms => (ms / 1000).toFixed(1) + ' s'
  return (
    <div className="page">
      <h1>Editor</h1>
      <Profile code={code} />
      <Modal showModal={showModal} resetPl={resetPl}/>
      {importError ? <div>
        <p role="alert">{importError}</p>
        <button onClick={() => library ? setGenreAttempt(n => n + 1) : setTrackAttempt(n => n + 1)}>
          {library ? 'Retry remaining artists' : 'Retry track import'}
        </button>
      </div> : !result && (!library || library.tracks.length > 0) && <p role="status">{progress}</p>}
      {library && <p>
        Imported <b>{library.tracks.length.toLocaleString()}</b> tracks by <b>{library.artists.length.toLocaleString()}</b> artists
        {' in ' + seconds(library.tracksReady - library.start) + '.'}
      </p>}
      {library?.tracks.length === 0 && <p>No playable music tracks were found in these playlists.</p>}
      {result && <div>
        <p role="status">
          Genre lookup took {seconds(result.finished - library.tracksReady)}.
          {' Total import time: ' + seconds(result.finished - library.start) + '.'}
          {result.unavailable > 0 && ' Spotify could not find ' + result.unavailable + ' artists.'}
          {result.genres.length === 0 && ' No genre was shared by two imported artists.'}
        </p>
        <Settings tracks={library.tracks} artists={library.artists} genres={result.genres} tagsById={library.byId}
          setOutPlay={showPlaylist} />
      </div>}
      {outPlay?.length === 0 && <p role="status">No tracks match these settings.</p>}
      {outPlay?.length > 0 &&
        <div>
          <h2>{"New Playlist - " + outPlay.length + " Tracks"}</h2>
          <div id="tracks_container">
            <table>
              <thead>
                <tr>
                  <th>Track</th>
                  <th>Artist</th>
                  <th>Album</th>
                  <th>Release Year</th>
                </tr>
              </thead>
              <tbody>
                {outPlay.slice(0, previewCount).map(track =>
                  <tr key={track.id}>
                    <td>{track.name}</td>
                    <td>{track.artists.map(itm => itm.name).join(', ')}</td>
                    <td>{track.album}</td>
                    <td>{track.release_date}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {previewCount < outPlay.length && <button onClick={() => setPreviewCount(n => n + 100)}>
            Show more tracks ({previewCount} of {outPlay.length})
          </button>}
          <div className="output_container">
            <h3>Export Playlist</h3>
            <div className="text_container">
              <div id="out1">
                <p className="out_title">Playlist Title</p>
                <input type="text" value={plTitle} onInput={e => setPlTitle(e.target.value)} placeholder="Enter Title..." className="text title_text"></input>
              </div>
              <div id="out2">
                <p className="out_title">Description</p>
                <textarea value={plDesc} onInput={e => setPlDesc(e.target.value)} placeholder="Enter Description..." className="text desc_text"></textarea>
              </div>
              {/* <div id="out3">
                <p className="out_title">Is Public?</p>
                <input type="checkbox" value={plPublic} onClick={handleCheck}></input>
              </div> */}
            </div>
            <button
              onClick={exportPlaylist}
              disabled={exporting || plTitle.trim().length === 0}
            >
              {exporting ? 'Exporting…' : 'Create Playlist'}
            </button>
            {exportError && <p role="alert">{exportError}</p>}
          </div>
        </div>
      }
    </div>
  )
}

export default Editor;
