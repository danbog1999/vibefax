// Everything the board says. To add a language, add a block here; the tests name what is missing.

const pick = (n, one, few, many) => {
  const d = n % 10, h = n % 100
  return d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many
}
const s = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`
const group = (n, mark) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, mark)

export const WORDS = {
  en: {
    name: 'English',
    days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    date: (day, d, month) => `${day} ${d} ${month}`,
    pages: { 100: 'SESSIONS', 200: 'LIMITS', 300: 'GITHUB', 400: 'REPLIES', 900: 'SETUP' },
    tags: { working: 'LIVE', waiting: 'YOUR MOVE', done: 'DONE', error: 'ERROR', stopped: 'STOPPED', idle: 'IDLE', ended: 'CLOSED' },
    news: 'NEWS', demo: 'DEMO', hold: 'HOLD',
    today: 'TODAY', calls: (n) => `${group(n, ',')} tool ${n === 1 ? 'call' : 'calls'}`, prompts: (n) => s(n, 'prompt'),
    head: { waiting: (n) => `${n} ${n === 1 ? 'NEEDS' : 'NEED'} YOU`, working: (n) => `${n} WORKING`, done: () => 'ALL DONE', idle: () => 'ALL QUIET', none: () => 'NO SIGNAL' },
    also: (c) => [c.waiting && s(c.waiting, 'session needs you', 'sessions need you'), c.working && `${c.working} working`, c.done && `${c.done} done`, c.idle && `${c.idle} idle`].filter(Boolean).join(', '),
    empty: 'No sessions yet. Send a prompt in any Claude Code session and it shows up here.',
    off: 'VIBEFAX is off. Type /p100 to turn it on again.',
    more: (n) => `and ${n} more`,
    unknown: 'unnamed session', scratch: 'scratch session', context: (n) => `context ${n}%`,
    verbs: { think: 'Thinking', run: 'Running a command', edit: 'Editing files', read: 'Reading code', web: 'Searching the web', mcp: 'Using a connected tool', work: 'Working', agents: (n) => `Leading ${s(n, 'helper agent')}` },
    asks: { permission: 'Wants your permission', question: 'Has a question for you', plan: 'Has a plan to approve' },
    states: { done: 'Finished, over to you', error: 'Stopped by an error', stopped: 'Stopped by you', ended: 'Closed', idle: 'Open, nothing to do yet' },
    now: 'just now', min: (n) => `${n} min`, hour: (h, m) => `${h} h` + (m ? ` ${m} min` : ''), day: (n) => s(n, 'day'),
    limits: { title: 'LIMITS', sub: 'how much you have used', five_hour: 'These 5 hours', seven_day: 'This week', model: (n) => `This week, ${n}`, fresh: 'new window', until: (t) => `until ${t}`, none: 'No reading yet. Limits arrive with the next reply, on Pro and Max plans.', age: (a) => (a === 'just now' ? 'Read just now.' : `Read ${a} ago.`), more: 'Press m to add the weekly limit of each model.' },
    outlook: { storm: (what, t) => `Storm ${t}: at this pace ${what} runs out.`, cloud: (n) => `Cloudy: about ${n}% by the end of the week.`, sun: (n) => `Sunny: about ${n}% by the end of the week.`, fog: 'Fog. The forecast needs two hours of readings.', week: 'the week', short: (t) => `at this pace runs out ${t}` },
    when: { today: 'today', tomorrow: 'tomorrow', on: ['on Sunday', 'on Monday', 'on Tuesday', 'on Wednesday', 'on Thursday', 'on Friday', 'on Saturday'], at: (day, h) => `${day} around ${h ? h + ':00' : 'midnight'}` },
    github: { sub: 'pull requests', review: (n) => `${n === 1 ? 'waits' : 'wait'} for your review`, none: 'Nothing waits for your review.', mine: 'YOURS, OPEN', empty: 'You have none open.', off: ['This page is off.', 'Press g to turn it on. It then asks GitHub every five minutes,', 'with the gh tool you are already signed in to.'], wait: 'Asking GitHub…', news: (n) => `${s(n, 'pull request')} ${n === 1 ? 'waits' : 'wait'} for your review`, age: (a) => (a === 'just now' ? 'Checked just now.' : `Checked ${a} ago.`), states: { draft: 'draft', failed: 'checks failed', changes: 'changes requested', running: 'checks running', approved: 'approved', review: 'waiting for review' } },
    replies: { title: 'REPLIES', sub: 'what Claude said last', none: 'No finished replies yet.' },
    flash: { done: 'DONE!', waiting: 'YOUR MOVE!', error: 'OH NO!', queue: (n) => `${n} more to come`, says: { done: (p) => `${p} has finished.`, error: (p) => `${p} was stopped by an error.`, permission: (p) => `${p} wants your permission.`, question: (p) => `${p} has a question for you.`, plan: (p) => `${p} has a plan to approve.` }, again: (p, a) => `${p} is still waiting for you, ${a} now.` },
    setup: { title: 'SETUP', sub: 'press a letter', on: 'ON', off: 'OFF', rows: { l: ['Language', 'Next:'], r: ['Show text', 'Off: prompts and replies are grey blocks'], s: ['Sound', 'A chime while the board is open, macOS only'], n: ['Nudge', 'One line when another session needs you'], g: ['GitHub', 'Your pull requests, through the gh tool'], m: ['Model limits', 'Weekly limit per model, from claude /usage'] }, tv: 'TV', tvOff: 'Not paired: github.com/danbog1999/vibefax', tvOn: (a) => `Sending to ${a}`, tvBad: (a, why) => `${a}: ${why}` },
    keys: { hold: 'Hold', reveal: 'Reveal', conceal: 'Conceal' }, needs: (p) => `${p} needs you`,
    errors: { gh: 'gh was not found. Install it from cli.github.com, then press g twice.', ghAuth: 'gh is not signed in. Run gh auth login, then press g twice.', ghFail: 'GitHub did not answer. Trying again soon.', claude: 'claude was not found on the PATH.', usage: 'claude /usage gave no limits.' },
    tv: { refused: 'the TV refused the code', busy: 'another computer is on this TV', silent: 'the TV does not answer' },
    news_: { working: (v) => `is live: ${v}`, done: 'has finished', error: 'was stopped by an error', limit: (n) => `Limit, ${n}`, all: 'week', none: 'No news is good news.' },
  },
  sr: {
    name: 'Srpski',
    days: ['ned', 'pon', 'uto', 'sre', 'čet', 'pet', 'sub'],
    months: ['1.', '2.', '3.', '4.', '5.', '6.', '7.', '8.', '9.', '10.', '11.', '12.'],
    date: (day, d, month) => `${day} ${d}.${month}`,
    pages: { 100: 'SESIJE', 200: 'LIMITI', 300: 'GITHUB', 400: 'ODGOVORI', 900: 'OPCIJE' },
    tags: { working: 'UŽIVO', waiting: 'TVOJ POTEZ', done: 'GOTOVO', error: 'GREŠKA', stopped: 'STOP', idle: 'MIRUJE', ended: 'KRAJ' },
    news: 'VESTI', demo: 'DEMO', hold: 'STOJI',
    today: 'DANAS', calls: (n) => `${group(n, '.')} ${pick(n, 'poziv', 'poziva', 'poziva')} alata`, prompts: (n) => `${n} ${pick(n, 'zahtev', 'zahteva', 'zahteva')}`,
    head: { waiting: (n) => `${n} ${pick(n, 'ČEKA', 'ČEKAJU', 'ČEKA')}`, working: (n) => `${n} ${pick(n, 'RADI', 'RADE', 'RADI')}`, done: () => 'GOTOVO', idle: () => 'TIŠINA', none: () => 'NEMA SIGNALA' },
    also: (c) => [c.waiting && `${c.waiting} ${pick(c.waiting, 'sesija čeka na tebe', 'sesije čekaju na tebe', 'sesija čeka na tebe')}`, c.working && `${c.working} ${pick(c.working, 'radi', 'rade', 'radi')}`, c.done && `${c.done} ${pick(c.done, 'završena', 'završene', 'završenih')}`, c.idle && `${c.idle} ${pick(c.idle, 'miruje', 'miruju', 'miruje')}`].filter(Boolean).join(', '),
    empty: 'Još nema sesija. Pošalji zahtev u bilo kojoj Claude Code sesiji i pojaviće se ovde.',
    off: 'VIBEFAX je isključen. Ukucaj /p100 da ga ponovo uključiš.',
    more: (n) => `i još ${n}`,
    unknown: 'sesija bez imena', scratch: 'privremena sesija', context: (n) => `kontekst ${n} %`,
    verbs: { think: 'Razmišlja', run: 'Pokreće komandu', edit: 'Menja fajlove', read: 'Čita kod', web: 'Pretražuje web', mcp: 'Koristi povezani alat', work: 'Radi', agents: (n) => `Vodi ${n} ${pick(n, 'pomoćnog agenta', 'pomoćna agenta', 'pomoćnih agenata')}` },
    asks: { permission: 'Traži tvoju dozvolu', question: 'Ima pitanje za tebe', plan: 'Čeka da odobriš plan' },
    states: { done: 'Završila je, ti si na redu', error: 'Stala je zbog greške', stopped: 'Zaustavljena', ended: 'Zatvorena', idle: 'Otvorena, još bez zadatka' },
    now: 'upravo', min: (n) => `${n} min`, hour: (h, m) => `${h} h` + (m ? ` ${m} min` : ''), day: (n) => `${n} ${pick(n, 'dan', 'dana', 'dana')}`,
    limits: { title: 'LIMITI', sub: 'potrošnja plana', five_hour: 'Ovih 5 sati', seven_day: 'Ova nedelja', model: (n) => `Ova nedelja, ${n}`, fresh: 'nov ciklus', until: (t) => `do ${t}`, none: 'Još nema podataka. Stižu uz sledeći odgovor, na planovima Pro i Max.', age: (a) => (a === 'upravo' ? 'Očitano upravo.' : `Očitano pre ${a}.`), more: 'Pritisni m za nedeljni limit svakog modela.' },
    outlook: { storm: (what, t) => `Oluja ${t}: ovim tempom ističe ${what}.`, cloud: (n) => `Oblačno: oko ${n} % do kraja nedelje.`, sun: (n) => `Sunčano: oko ${n} % do kraja nedelje.`, fog: 'Magla. Za prognozu treba dva sata očitavanja.', week: 'nedeljni limit', short: (t) => `ovim tempom ističe ${t}` },
    when: { today: 'danas', tomorrow: 'sutra', on: ['u nedelju', 'u ponedeljak', 'u utorak', 'u sredu', 'u četvrtak', 'u petak', 'u subotu'], at: (day, h) => `${day} oko ${h ? h + ' h' : 'ponoći'}` },
    github: { sub: 'pull requestovi', review: (n) => `${pick(n, 'čeka', 'čekaju', 'čeka')} tvoj pregled`, none: 'Nijedan ne čeka tvoj pregled.', mine: 'TVOJI OTVORENI', empty: 'Nemaš otvorenih.', off: ['Ova strana je isključena.', 'Pritisni g da je uključiš. Tada na svakih pet minuta pita GitHub,', 'preko alata gh, sa prijavom koju već imaš.'], wait: 'Pitam GitHub…', news: (n) => `${n} ${pick(n, 'PR čeka', 'PR-a čekaju', 'PR-ova čeka')} tvoj pregled`, age: (a) => (a === 'upravo' ? 'Provereno upravo.' : `Provereno pre ${a}.`), states: { draft: 'nacrt', failed: 'provere pale', changes: 'traže izmene', running: 'provere u toku', approved: 'odobren', review: 'čeka pregled' } },
    replies: { title: 'ODGOVORI', sub: 'šta je Claude poslednje rekao', none: 'Još nema završenih odgovora.' },
    flash: { done: 'GOTOVO!', waiting: 'TVOJ POTEZ!', error: 'GREŠKA!', queue: (n) => `na čekanju još ${n}`, says: { done: (p) => `${p} je završila.`, error: (p) => `${p} je stala zbog greške.`, permission: (p) => `${p} traži tvoju dozvolu.`, question: (p) => `${p} ima pitanje za tebe.`, plan: (p) => `${p} čeka da odobriš plan.` }, again: (p, a) => `${p} i dalje čeka na tebe, već ${a}.` },
    setup: { title: 'PODEŠAVANJA', sub: 'pritisni slovo', on: 'DA', off: 'NE', rows: { l: ['Jezik', 'Sledeći:'], r: ['Prikaži tekst', 'Bez ovoga su zahtevi i odgovori sivi blokovi'], s: ['Zvuk', 'Zvono dok je tabla otvorena, samo na macOS-u'], n: ['Podsetnik', 'Jedan red kad te čeka druga sesija'], g: ['GitHub', 'Tvoji pull requestovi, preko alata gh'], m: ['Limiti modela', 'Nedeljni limit modela, preko claude /usage'] }, tv: 'TV', tvOff: 'Nije uparen: github.com/danbog1999/vibefax', tvOn: (a) => `Šaljem na ${a}`, tvBad: (a, why) => `${a}: ${why}` },
    keys: { hold: 'Zadrži', reveal: 'Otkrij', conceal: 'Sakrij' }, needs: (p) => `${p} čeka na tebe`,
    errors: { gh: 'Alat gh nije nađen. Instaliraj ga sa cli.github.com, pa pritisni g dvaput.', ghAuth: 'gh nije prijavljen. Pokreni gh auth login, pa pritisni g dvaput.', ghFail: 'GitHub ne odgovara. Uskoro pokušavam ponovo.', claude: 'Komanda claude nije nađena.', usage: 'claude /usage nije dao limite.' },
    tv: { refused: 'TV je odbio kod', busy: 'na ovom TV-u je drugi računar', silent: 'TV ne odgovara' },
    news_: { working: (v) => `radi uživo: ${v}`, done: 'je završila', error: 'je stala zbog greške', limit: (n) => `Limit, ${n}`, all: 'nedelja', none: 'Nema novosti, a to je dobra vest.' },
  },
}

export const words = (lang) => WORDS[lang] ?? WORDS.en

export function nextLang(lang) {
  const all = Object.keys(WORDS)
  return all[(all.indexOf(lang) + 1) % all.length]
}

// "just now", "4 min", "2 h 10 min", "3 days"
export function age(ms, w) {
  if (!(ms >= 45_000)) return w.now
  if (ms < 3_570_000) return w.min(Math.max(1, Math.round(ms / 60_000)))
  if (ms < 86_400_000) {
    const m = Math.round(ms / 60_000)
    return w.hour(Math.floor(m / 60), m % 60)
  }
  return w.day(Math.floor(ms / 86_400_000))
}

// A running clock: 0:07, 12:40, 1:02:05
export function running(ms) {
  const t = Math.max(0, Math.floor(ms / 1000)), two = (n) => String(n).padStart(2, '0')
  const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60
  return (h ? `${h}:${two(m)}` : m) + ':' + two(t % 60)
}

// "today around 14:00", "on Friday around 9:00"
export function when(at, now, w) {
  const d = new Date(Math.round(at / 3_600_000) * 3_600_000), hour = d.getHours(), midnight = (t) => new Date(t).setHours(0, 0, 0, 0)
  if (!hour) d.setHours(-1) // midnight belongs to the evening before
  const days = Math.round((midnight(d) - midnight(now)) / 86_400_000)
  return w.when.at(days <= 0 ? w.when.today : days === 1 ? w.when.tomorrow : w.when.on[d.getDay()], hour)
}
