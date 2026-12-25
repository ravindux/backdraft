const REGULAR = { family: 'Inter', style: 'Regular' };
const MEDIUM = { family: 'Inter', style: 'Medium' };

const MOBILE = { desktop: false, name: 'Mobile 390', width: 390, side: 20 };
const DESKTOP = { desktop: true, name: 'Desktop 1280', width: 1280, side: 80 };

const MENU_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7h18M3 12h18M3 17h18"/></svg>';

function buildComponents() {
  const sheet = board('Components', 'HUG', 'HUG', { fill: 'mist', gap: 32, pad: [32, 32, 32, 32] });

  const button = component('Type=Primary', { dir: 'HORIZONTAL', main: 'CENTER', cross: 'CENTER', h: 52, pad: [0, 24, 0, 24], fill: 'kiln', radius: 8 });
  linkText(button, 'Label', text(button, 'Label', 'Book a class', style(MEDIUM, 16, 24), 'white', { w: 'HUG' }));
  combine(sheet, 'Button', [button]);

  const field = component('State=Empty', { w: 350, gap: 6 });
  linkText(field, 'Label', text(field, 'Label', 'Email', style(REGULAR, 14, 20), 'ink'));
  const input = frame(field, 'Input', { dir: 'HORIZONTAL', cross: 'CENTER', h: 52, pad: [0, 1 + 16, 0, 1 + 16], fill: 'white', radius: 8, border: ['ink-60', 1, 1, 1, 1] });
  linkText(field, 'Placeholder', text(input, 'Placeholder', 'you@example.com', style(REGULAR, 16, 24), 'ink-60'));
  combine(sheet, 'Field', [field]);
  return sheet;
}

function buildHero(page, s) {
  const height = s.desktop ? 600 : 520;
  const hero = frame(page, 'Hero', { h: height, main: 'MAX' });
  pin(shape(hero, 'Photo', 'RECTANGLE', s.width, height, [photo('studio', s.width, height, 0.7, 0.5)]), 0, 0, 'STRETCH', 'STRETCH');
  pin(shape(hero, 'Overlay', 'RECTANGLE', s.width, 420, [gradient('top', [[0, '#22302e', 0.92], [1, '#22302e', 0]])]), 0, height - 420, 'STRETCH', 'MAX');

  const words = frame(hero, 'Hero text', { pad: [0, s.side, 32, s.side] });
  text(words, 'Label', 'Open studio', style(MEDIUM, 13, 20, 8), 'white', { upper: true });
  const heading = frame(words, 'Heading', { pad: [8, 0, 12, 0] });
  text(heading, 'Heading', 'Make a bowl by\u00a0Sunday', s.desktop ? style(MEDIUM, 64, 70, -2) : style(MEDIUM, 40, 46, -2), 'white');
  text(words, 'Text', 'Two evenings at the wheel, clay and firing included.', style(REGULAR, 16, 24), 'white');
  const action = frame(words, 'Action', { pad: [24, 0, 0, 0] });
  instance(action, 'Button', 'Type=Primary', 'Button / Book a class', s.desktop ? 200 : 'FILL', { Label: 'Book a class' });
}

function buildClasses(page, s) {
  const section = frame(page, 'Classes', { gap: 24, pad: [64, s.side, 64, s.side], fill: 'mist' });
  text(section, 'Heading', 'Classes this month', style(MEDIUM, 28, 36, -1), 'ink');
  const list = frame(section, 'List', s.desktop ? { dir: 'HORIZONTAL', gap: 24 } : { gap: 16 });
  [
    ['First bowl', 'For beginners. Six places per evening.', '€60', [['Six places', { font: MEDIUM, colour: 'ink' }]]],
    ['Glazing', 'Bring a fired piece and try three glazes.', '€35']
  ].forEach(function (item) {
    const card = frame(list, 'Class / ' + item[0], {
      gap: 16, pad: [25, 25, 25, 25], fill: 'white', radius: 12, border: ['line', 1, 1, 1, 1],
      shadow: [{ x: 0, y: 2, blur: 8, color: '#22302e', opacity: 0.08 }]
    });
    const about = frame(card, 'About', { gap: 4 });
    text(about, 'Name', item[0], style(MEDIUM, 20, 28), 'ink');
    text(about, 'Text', item[1], style(REGULAR, 16, 24), 'ink-60', { runs: item[3] });
    text(card, 'Price', item[2], style(REGULAR, 16, 24), 'ink');
  });
}

function buildPage(s) {
  const page = board(s.name, s.width, 'HUG', { fill: 'white' });
  const header = frame(page, 'Header', { dir: 'HORIZONTAL', cross: 'CENTER', h: 64, pad: [0, s.side, 1, s.side], border: ['line', 0, 0, 1, 0] });
  text(header, 'Logo', 'Harbour Clay', style(MEDIUM, 18, 24), 'ink');
  if (s.desktop) {
    const nav = frame(header, 'Navigation', { dir: 'HORIZONTAL', w: 'HUG', gap: 32 });
    ['Classes', 'Visit'].forEach(function (label) { text(nav, label, label, style(REGULAR, 16, 24), 'ink', { w: 'HUG' }); });
  } else {
    icon(header, 'Menu', MENU_ICON, 24, 'ink');
  }

  buildHero(page, s);
  buildClasses(page, s);

  const book = frame(page, 'Book', { gap: 24, pad: [64, s.side, 64, s.side] });
  text(book, 'Heading', 'Get the dates', style(MEDIUM, 28, 36, -1), 'ink');
  const form = frame(book, 'Form', s.desktop ? { dir: 'HORIZONTAL', cross: 'MAX', gap: 16 } : { gap: 16 });
  instance(form, 'Field', 'State=Empty', 'Field / Email', s.desktop ? 400 : 'FILL', { Label: 'Email', Placeholder: 'you@example.com' });
  instance(form, 'Button', 'Type=Primary', 'Button / Send', s.desktop ? 220 : 'FILL', { Label: 'Send me the dates' });

  const footer = frame(page, 'Footer', { pad: [32, s.side, 32, s.side], fill: 'ink' });
  text(footer, 'Text', 'Harbour Clay is an invented studio for this demo.', style(REGULAR, 14, 20), 'white');
  return page;
}

function buildMenu() {
  const menu = board('Mobile 390 / Menu open', 390, 844, { fill: 'white', pad: [0, 20, 0, 20] });
  const top = frame(menu, 'Top', { dir: 'HORIZONTAL', cross: 'CENTER', h: 64 });
  text(top, 'Logo', 'Harbour Clay', style(MEDIUM, 18, 24), 'ink');
  ['Classes', 'Visit'].forEach(function (label) {
    const link = frame(menu, 'Link / ' + label, { pad: [1 + 16, 0, 16, 0], border: ['line', 1, 0, 0, 0] });
    text(link, 'Label', label, style(REGULAR, 24, 32), 'ink');
  });
  return menu;
}

function buildBoards() {
  const components = buildComponents(); // first, so the pages can use them
  return [[buildPage(MOBILE)], [buildMenu()], [buildPage(DESKTOP)], [components]];
}
