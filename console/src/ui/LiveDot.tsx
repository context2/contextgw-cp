// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Tooltip } from '@mantine/core';
import { useLiveStatus } from '../live';
import '../styles/live.css';

// A small dot in the header: green while pages update by themselves, amber while the stream reconnects
export function LiveDot() {
  const status = useLiveStatus();
  const label = status === 'live' ? 'Connected' : 'Reconnecting';
  const tone = status === 'live' ? 'success' : status === 'connecting' ? 'neutral' : 'warning';
  return (
    <Tooltip label={label} openDelay={120}>
      <span className="live-dot" role="status" aria-label={`Live updates: ${label}`}>
        <i className={`dot tone-${tone}`} aria-hidden="true" />
        <span className="live-dot-word">Live</span>
      </span>
    </Tooltip>
  );
}
