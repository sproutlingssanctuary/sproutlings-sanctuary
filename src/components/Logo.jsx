import React from 'react';
import { APP_NAME } from '../config';

// Pictures live in the public folder: logo.png, logo-kids.png and icon.png
export function Logo({ width = 320 }) {
  return <img className="logo-art" src="/logo.png" alt={APP_NAME} width="1100" height="557" style={{ width, maxWidth: '86%', height: 'auto', display: 'inline-block' }} />;
}

export function LogoMark({ height = 42 }) {
  return <img className="logo-art" src="/logo-kids.png" alt="" style={{ height, width: 'auto', display: 'block' }} />;
}
