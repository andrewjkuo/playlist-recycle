import './Settings.css'
import {useMemo, useState} from 'react'
import Select from 'react-select'
import { Slider, RangeSlider } from './Slider'
import CheckBox from './CheckBox'
import ArtistMatches, { matchArtists } from './ArtistMatches'

function compareText(first, second) {
  const a = first.toLowerCase()
  const b = second.toLowerCase()
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

const playlistGen = (tracks, sources, includeAll, setOutPlay) => {
  const outTracks = tracks.filter(track => includeAll || track.artists.some(artist => sources.has(artist.id)))
  outTracks.sort((a, b) =>
    compareText(a.artists[0].name, b.artists[0].name) ||
    a.release_date - b.release_date || compareText(a.name, b.name)
  )
  setOutPlay(outTracks)
}

const Settings = ({ tracks, artists, genres, tagsById, setOutPlay }) => {
  const [explicit, setExplicit] = useState(true)
  const [minYear, maxYear] = useMemo(() => {
    let min = Infinity
    let max = -Infinity
    for (const track of tracks) {
      if (track.release_date == null) continue
      min = Math.min(min, track.release_date)
      max = Math.max(max, track.release_date)
    }
    return [min, max]
  }, [tracks])
  const [minKeepYear, setMinKeepYear] = useState(minYear)
  const [maxKeepYear, setMaxKeepYear] = useState(maxYear)
  const [simAgg, setSimAgg] = useState(1.1)
  const [keepArt, setKeepArt] = useState([])
  const [keepGen, setKeepGen] = useState([])

  const artistOpts = useMemo(() => artists.map(artist => ({
    value: artist.id, label: artist.name
  })).sort((a, b) => compareText(a.label, b.label)), [artists])

  const genreOpts = useMemo(() => {
    const counts = new Map(genres.map(row => [row.genre, row.genre_count]))
    return Array.from(counts, ([value, count]) => ({
      value, label: value + ' (' + count + ' artists)'
    })).sort((a, b) => compareText(a.label, b.label))
  }, [genres])

  const threshold = Math.sqrt(artists.length) * simAgg * simAgg
  const sources = matchArtists(genres, keepArt, keepGen, threshold)
  const fullYearRange = minKeepYear === minYear && maxKeepYear === maxYear
  const eligible = tracks.filter(track => (!track.explicit || explicit) &&
    (track.release_date == null ? fullYearRange :
      track.release_date >= minKeepYear && track.release_date <= maxKeepYear))

  return (
    <div id="settings">
      <h3>Playlist Parameters</h3>
      <div id="checkbox_group">
        <CheckBox
          checked={explicit}
          setChecked={setExplicit}
          label={'Include Explicit Tracks?'}
        />
      </div>
      <div id='slider_group'>
        <div id="year_slider">
          <div className="tooltip tooltip_l">
            <p className="widget_title slider_title">Release Years</p>
            <span className="tooltiptext tooltiptext_l">
              Choose a range of years (inclusive of min and max).
              Only tracks released in this period will be included.
            </span>
          </div>
          {minYear < maxYear ? <RangeSlider
            min={minYear}
            max={maxYear}
            setMinKeepYear={setMinKeepYear}
            setMaxKeepYear={setMaxKeepYear}
          /> : <p>{Number.isFinite(minYear) ? minYear : 'Unknown release years'}</p>}
        </div>
        <div id="similar_slider">
          <div className="tooltip tooltip_r">
            <p className="widget_title slider_title">Similarity Threshold</p>
            <span className="tooltiptext tooltiptext_r">
              This parameter controls how aggressively the tool will search
              for similar artists. If set to min then only the specific
              artists chosen will be included. Experiment with different
              values until you get a playlist you like.
            </span>
          </div>
          <Slider 
            min={0.0}
            max={2.0}
            value={simAgg}
            scale={0.1}
            numLabels={false}
            setSimAgg={setSimAgg}
          />
        </div>
      </div>
      <div className="tooltip tooltip_l">
        <p className="widget_title">Artists</p>
        <span className="tooltiptext tooltiptext_l">
          Choose some artists that you want included.
          The tool will populate your playlist with them
          and artists in similar genres.
        </span>
      </div>
      <Select
        aria-label="Artists"
        options={artistOpts}
        isMulti={true}
        onChange={data => {setKeepArt(data.map(itm => itm.value))}}
        className="select_box"
      />
      <div className="tooltip tooltip_l">
        <p className="widget_title">Genres</p>
        <span className="tooltiptext tooltiptext_l">
          Choose a genre to include artists who share it. This list shows
          genres Spotify returned for at least two artists in your import.
        </span>
      </div>
      <Select
        aria-label="Genres"
        options={genreOpts}
        isMulti={true}
        onChange={data => {setKeepGen(data.map(itm => itm.value))}}
        className="select_box"
      />
      {keepArt.length > 0 && <ArtistMatches artists={artists} tagsById={tagsById} keepArt={keepArt}
        keepGen={keepGen} threshold={threshold} sources={sources} tracks={eligible} />}
      <button onClick={() => playlistGen(eligible, sources, !keepArt.length && !keepGen.length, setOutPlay)}>Generate Playlist</button>
    </div>
  )
}

export default Settings
