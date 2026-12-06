import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

const sdkProperties = [
  'token', 'distinct_id', '$device_id', '$session_id', '$window_id', '$pageview_id',
  '$process_person_profile', '$is_identified', '$lib', '$lib_version',
  '$browser', '$browser_version', '$os', '$os_version', '$device_type',
  '$screen_height', '$screen_width', '$viewport_height', '$viewport_width'
]

// The SDK also adds session-entry URLs and campaign properties. Only forward
// the fields used for anonymous traffic reports, including on OAuth redirects.
function pageviewOnly(event) {
  if (event?.event !== '$pageview') return null
  const pathname = event.properties.$pathname
  if (pathname !== '/' && pathname !== '/editor') return null

  const properties = {
    app: 'playlist-recycle',
    $host: window.location.host,
    $pathname: pathname,
    $current_url: window.location.origin + pathname
  }
  if (document.referrer) {
    try {
      const referrer = new URL(document.referrer)
      if (['http:', 'https:'].includes(referrer.protocol)) {
        properties.$referrer = referrer.origin
        properties.$referring_domain = referrer.hostname
      }
    } catch {
      // A malformed referrer has no usable traffic source.
    }
  }
  for (const key of sdkProperties) {
    if (event.properties[key] !== undefined) properties[key] = event.properties[key]
  }
  return { uuid: event.uuid, timestamp: event.timestamp, event: event.event, properties }
}

let clientPromise

export default function Pageviews() {
  const { pathname, search, hash } = useLocation()
  const route = pathname.toLowerCase().replace(/\/$/, '') || '/'
  const query = new URLSearchParams(search)
  const isAuthReturn = ['code', 'state', 'error', 'access_token', 'refresh_token'].some(key => query.has(key))
  const page = !isAuthReturn && !hash && ['/', '/editor'].includes(route) ? route : null

  useEffect(() => {
    if (!page) return
    if (!clientPromise) {
      const token = document.querySelector('meta[name="posthog-project-token"]')?.content
      const host = document.querySelector('meta[name="posthog-api-host"]')?.content
      if (!/^phc_[A-Za-z0-9]+$/.test(token) || !/^https:\/\/[a-z0-9.-]+\/?$/i.test(host)) return
      clientPromise = import('posthog-js/dist/module.slim.no-external').then(({ default: posthog }) => posthog.init(token, {
        api_host: host,
        person_profiles: 'never',
        autocapture: false,
        capture_pageview: false,
        capture_pageleave: false,
        disable_session_recording: true,
        advanced_disable_flags: true,
        save_campaign_params: false,
        save_referrer: false,
        before_send: pageviewOnly
      })).catch(() => {
        // Analytics can be blocked independently of the application.
        clientPromise = undefined
      })
    }
    clientPromise.then(client => client?.capture('$pageview', { $pathname: page }))
  }, [page])

  return null
}
