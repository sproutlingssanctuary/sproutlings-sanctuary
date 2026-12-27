import React from 'react';

const P = {
  sprout: 'M12 21v-9M12 14C7 14 4 11 4 6c5 0 8 3 8 8ZM12 12c0-4 3-7 8-7 0 5-3 8-8 7Z',
  note: 'M6 3h9l4 4v14H6zM9 12h7M9 16h7M9 8h3',
  alert: 'M12 3 2 20h20zM12 10v4M12 17.500v.01',
  bandage: 'M4.500 14.500l10-10a3.500 3.500 0 0 1 5 5l-10 10a3.500 3.500 0 0 1-5-5zM9 9l6 6',
  chat: 'M4 5h16v11H10l-5 4v-4H4z',
  meal: 'M7 3v18M4 3v5a3 3 0 0 0 6 0V3M17 21V3c-3 1-4 4-4 8h4',
  nap: 'M20 14A8.500 8.500 0 1 1 10 4a7 7 0 0 0 10 10Z',
  pin: 'M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11ZM12 12v-.01',
  child: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM5 21c0-4 3-6 7-6s7 2 7 6',
  people: 'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7ZM2.500 20c0-4 3-6 6.500-6s6.500 2 6.500 6M16 4.500a3.500 3.500 0 0 1 0 6.500M18 14.500c2.300.8 3.500 2.700 3.500 5.500',
  phone: 'M6 3h4l1.500 5L9 10c1 2.500 2.500 4 5 5l2-2.500 5 1.500v4c0 2-1.500 3-3 3C10 21 3 14 3 6c0-1.500 1-3 3-3Z',
  key: 'M8 19a4.500 4.500 0 1 0 0-9 4.500 4.500 0 0 0 0 9ZM11.500 11.500 20 3M16 7l3 3',
  cake: 'M4 21h16v-8H4zM4 16c2 2 4 2 5.500 0 1.500 2 3.500 2 5 0 1.500 2 3.500 2 5.500 0M12 13V9M12 5.500v.01',
  diaper: 'M3 6h18v4c-4 0-6 4-6 8H9c0-4-2-8-6-8z',
  grow: 'M12 20V5M6 11l6-6 6 6',
};

export default function Icon({ name, size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d={P[name] || P.sprout} />
    </svg>
  );
}
