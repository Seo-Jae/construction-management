const icons = {
  table: 'M1.5 3.5h13v9h-13z M2 6.5h12 M2 9.5h12 M6 7v5 M10 7v5',
  pivot: 'M1.5 3.5h8v9h-8z M2 6.5h7 M2 9.5h7 M5.5 7v5 M10.5 7h4v4 M12.5 9l2 2 2-2',
  image: 'M1.5 2.5h13v11h-13z M2 12l4-4 3 3 2-2 3 3 M10.5 5.5a1 1 0 1 0 2 0 1 1 0 1 0-2 0',
  shape: 'M1.5 2.5h9v8h-9z M9.5 7l5 3.5-3.5 4.5-5-3.5z',
  diagram: 'M5.5 2.5h5v3h-5z M8 6v3 M3 10v-1h10v1 M1 10.5h4v3h-4z M11 10.5h4v3h-4z',
  recommend: 'M1.5 3v10.5H14 M4 11h1V8H4z M7 11h1V6H7z M12 2v5 M9.5 4.5h5',
  bar: 'M1.5 3v10.5h13 M4 11h2V7H4z M8 11h2V4H8z M12 11h2V6h-2z',
  line: 'M1.5 3v10.5h13 M3.5 10.5l3-4 3 2.5 4.5-5',
  pie: 'M7 2.5a5.5 5.5 0 1 0 6 6H7z M9 1.5v5h5a5 5 0 0 0-5-5z',
  pivotChart: 'M1.5 2.5h13v11h-13z M2 5.5h12 M4.5 11v-2 M7 11V7 M9.5 11V8 M12 11V7',
  sparkLine: 'M1.5 4h13v8h-13z M3 10l3-3 2 2 4.5-3',
  sparkColumn: 'M1.5 4h13v8h-13z M4 10V8 M6.5 10V6 M9 10V7 M11.5 10V6',
  sparkWin: 'M1.5 4h13v8h-13z M3.5 8h9 M4 7V6 M6.5 9v1 M9 7V6 M11.5 9v1',
  link: 'M6 5l2-2a3 3 0 0 1 4.2 4.2l-2 2 M10 11l-2 2a3 3 0 0 1-4.2-4.2l2-2 M6 10l4-4',
  text: 'M1.5 2.5h13v11h-13z M4 5.5h5 M6.5 5.5v5 M9 8h3 M9 10h3',
  wordArt: 'M3 13l7-10 2 10 M5 10h6 M1 12l3 1.5 M12 11.5l3 1.5',
  formula: 'M2 13c2 1 3-2 3.4-4l.8-4c.4-2 1.3-2.5 2.8-2 M3 7h5 M9 8.5l4.5 4.5 M13.5 8.5L9 13',
  symbol: 'M2 12.5h3V11a5 5 0 1 1 6 0v1.5h3',
  note: 'M2 2.5h12v8H8L4 13v-2.5H2z M5 5h6 M5 7.5h5',
  view: 'M1.5 3.5h13v9h-13z M4 6h5 M4 8h8 M4 10h8',
};

export default function WorkbookInsertIcon({kind}) {
  return <svg className="lw-insert-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
    <path d={icons[kind]} fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}
