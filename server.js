const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const fs = require('fs');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });
const DATA_FILE = path.join(__dirname, 'data', 'db.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function loadDB() {
  if (!fs.existsSync(DATA_FILE)) return null;
  return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
}
function saveDB(db) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}
function nowDate() {
  return new Date().toLocaleDateString('en-GB', { day:'2-digit', month:'short', year:'numeric' });
}
function broadcast(type, payload) {
  const msg = JSON.stringify({ type, payload });
  wss.clients.forEach(c => { if (c.readyState === WebSocket.OPEN) c.send(msg); });
}

function initDB() {
  const dataDir = path.join(__dirname, 'data');
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  if (fs.existsSync(DATA_FILE)) return;
  const db = {
    accounts: {
      S16933: { id:'S16933', pass:'Rowel@123',  role:'student', name:'Mohammed Rowel',  quizDone:false, quizGenres:[], credits:0, issued:[], reserved:[], history:[], reviews:{}, blocked:false, issueLedger:[] },
      S10273: { id:'S10273', pass:'Hisham@456', role:'student', name:'Hisham Ahmed',     quizDone:false, quizGenres:[], credits:0, issued:[], reserved:[], history:[], reviews:{}, blocked:false, issueLedger:[] },
      S17629: { id:'S17629', pass:'Gaffar@789', role:'student', name:'Syed Abdul Gaffar',quizDone:false, quizGenres:[], credits:0, issued:[], reserved:[], history:[], reviews:{}, blocked:false, issueLedger:[] },
      S10379: { id:'S10379', pass:'Spk@2024',   role:'student', name:'SPK',              quizDone:false, quizGenres:[], credits:0, issued:[], reserved:[], history:[], reviews:{}, blocked:false, issueLedger:[] },
      S14210: { id:'S14210', pass:'Mahir@321',  role:'student', name:'Mahir',            quizDone:false, quizGenres:[], credits:0, issued:[], reserved:[], history:[], reviews:{}, blocked:false, issueLedger:[] },
      S17644: { id:'S17644', pass:'Absaar@654', role:'student', name:'Absaar Rehaan',    quizDone:false, quizGenres:[], credits:0, issued:[], reserved:[], history:[], reviews:{}, blocked:false, issueLedger:[] },
      admin:  { id:'admin',  pass:'admin2024',  role:'admin',   name:'Library Admin' }
    },
    books: getDefaultBooks(),
    activityLog: []
  };
  saveDB(db);
  console.log('✅ Database initialised.');
}

// ── Auth ──────────────────────────────────────────────────
app.post('/api/login', (req, res) => {
  const { id, pass } = req.body;
  const db = loadDB();
  const acc = db.accounts[id];
  if (!acc || acc.pass !== pass) return res.json({ ok:false, error:'Invalid ID or password.' });
  const { pass:_, ...safe } = acc;
  res.json({ ok:true, user:safe });
});

// ── Student data ──────────────────────────────────────────
app.get('/api/data', (req, res) => {
  const db = loadDB();
  res.json({ books: db.books, activityLog: db.activityLog });
});

app.get('/api/student/:id', (req, res) => {
  const db = loadDB();
  const acc = db.accounts[req.params.id];
  if (!acc) return res.json({ ok:false });
  const { pass:_, ...safe } = acc;
  res.json({ ok:true, user:safe });
});

// ── Admin data ────────────────────────────────────────────
app.get('/api/admin/students', (req, res) => {
  const db = loadDB();
  const students = Object.values(db.accounts)
    .filter(a => a.role === 'student')
    .map(({ pass, ...s }) => s);
  res.json(students);
});

app.get('/api/admin/student/:id', (req, res) => {
  const db = loadDB();
  const acc = db.accounts[req.params.id];
  if (!acc || acc.role !== 'student') return res.json({ ok:false });
  const { pass:_, ...safe } = acc;
  // Enrich ledger with book titles
  const ledger = (safe.issueLedger || []).map(entry => {
    const book = db.books.find(b => b.id === entry.bookId);
    return { ...entry, bookTitle: book ? book.title : entry.bookTitle || entry.bookId, bookEmoji: book ? book.emoji : '📖' };
  });
  res.json({ ok:true, user:{ ...safe, issueLedger: ledger } });
});

// ── Quiz ──────────────────────────────────────────────────
app.post('/api/quiz', (req, res) => {
  const { userId, quizGenres } = req.body;
  const db = loadDB();
  db.accounts[userId].quizDone = true;
  db.accounts[userId].quizGenres = quizGenres;
  saveDB(db);
  broadcast('USER_UPDATE', { userId });
  res.json({ ok:true });
});

// ── Issue ─────────────────────────────────────────────────
app.post('/api/issue', (req, res) => {
  const { userId, bookId } = req.body;
  const db = loadDB();
  const u = db.accounts[userId];
  const b = db.books.find(x => x.id === bookId);
  if (!b || b.issuedBy) return res.json({ ok:false, error:'Book already issued.' });
  if (u.blocked) return res.json({ ok:false, error:'Your account is blocked. Please contact the librarian.' });
  if (u.issued.length >= 3) return res.json({ ok:false, error:'You can only issue up to 3 books at a time.' });
  b.issuedBy = userId;
  if (!u.issued.includes(bookId)) u.issued.push(bookId);
  if (!u.history.includes(bookId)) u.history.push(bookId);
  if (b.reservedBy === userId) { b.reservedBy = null; u.reserved = u.reserved.filter(x => x !== bookId); }
  if (!u.issueLedger) u.issueLedger = [];
  u.issueLedger.unshift({ bookId, bookTitle: b.title, issueDate: nowDate(), returnDate: null, status: 'issued' });
  db.activityLog.unshift({ studentId:userId, bookTitle:b.title, action:'Issued', date:nowDate() });
  saveDB(db);
  broadcast('BOOKS_UPDATE', { books:db.books, activityLog:db.activityLog });
  broadcast('USER_UPDATE', { userId });
  res.json({ ok:true });
});

// ── Return ────────────────────────────────────────────────
app.post('/api/return', (req, res) => {
  const { userId, bookId } = req.body;
  const db = loadDB();
  const u = db.accounts[userId];
  const b = db.books.find(x => x.id === bookId);
  if (!b) return res.json({ ok:false });
  b.issuedBy = null;
  u.issued = u.issued.filter(x => x !== bookId);
  // Update ledger entry
  const ledgerEntry = (u.issueLedger || []).find(e => e.bookId === bookId && e.status === 'issued');
  if (ledgerEntry) { ledgerEntry.returnDate = nowDate(); ledgerEntry.status = 'returned'; }
  // Auto-issue to reserver
  if (b.reservedBy) {
    const reserver = db.accounts[b.reservedBy];
    if (reserver && !reserver.blocked && reserver.issued.length < 3) {
      b.issuedBy = b.reservedBy;
      reserver.issued.push(bookId);
      if (!reserver.history.includes(bookId)) reserver.history.push(bookId);
      reserver.reserved = reserver.reserved.filter(x => x !== bookId);
      if (!reserver.issueLedger) reserver.issueLedger = [];
      reserver.issueLedger.unshift({ bookId, bookTitle: b.title, issueDate: nowDate(), returnDate: null, status: 'issued' });
      b.reservedBy = null;
      db.activityLog.unshift({ studentId:reserver.id, bookTitle:b.title, action:'Auto-issued (reservation)', date:nowDate() });
      broadcast('USER_UPDATE', { userId:reserver.id });
    } else {
      if (reserver) reserver.reserved = reserver.reserved.filter(x => x !== bookId);
      b.reservedBy = null;
    }
  }
  db.activityLog.unshift({ studentId:userId, bookTitle:b.title, action:'Returned', date:nowDate() });
  saveDB(db);
  broadcast('BOOKS_UPDATE', { books:db.books, activityLog:db.activityLog });
  broadcast('USER_UPDATE', { userId });
  res.json({ ok:true });
});

// ── Reserve ───────────────────────────────────────────────
app.post('/api/reserve', (req, res) => {
  const { userId, bookId } = req.body;
  const db = loadDB();
  const u = db.accounts[userId];
  const b = db.books.find(x => x.id === bookId);
  if (!b || !b.issuedBy) return res.json({ ok:false, error:'Book is now available — issue it directly!' });
  if (u.blocked) return res.json({ ok:false, error:'Your account is blocked. Please contact the librarian.' });
  if (u.credits < 65) return res.json({ ok:false, error:'You need 65+ credits to reserve books.' });
  if (b.reservedBy) return res.json({ ok:false, error:'Already reserved by someone else.' });
  b.reservedBy = userId;
  u.reserved.push(bookId);
  db.activityLog.unshift({ studentId:userId, bookTitle:b.title, action:'Reserved', date:nowDate() });
  saveDB(db);
  broadcast('BOOKS_UPDATE', { books:db.books, activityLog:db.activityLog });
  broadcast('USER_UPDATE', { userId });
  res.json({ ok:true });
});

// ── Cancel reserve ────────────────────────────────────────
app.post('/api/cancel-reserve', (req, res) => {
  const { userId, bookId } = req.body;
  const db = loadDB();
  const u = db.accounts[userId];
  const b = db.books.find(x => x.id === bookId);
  if (!b) return res.json({ ok:false });
  b.reservedBy = null;
  u.reserved = u.reserved.filter(x => x !== bookId);
  saveDB(db);
  broadcast('BOOKS_UPDATE', { books:db.books, activityLog:db.activityLog });
  broadcast('USER_UPDATE', { userId });
  res.json({ ok:true });
});

// ── Review ────────────────────────────────────────────────
app.post('/api/review', (req, res) => {
  const { userId, bookId, stars, text } = req.body;
  const db = loadDB();
  const u = db.accounts[userId];
  const b = db.books.find(x => x.id === bookId);
  if (!b) return res.json({ ok:false });
  u.reviews[bookId] = { stars, text, date: new Date().toLocaleDateString() };
  u.credits += 5;
  if (b.reviewCount > 0) b.rating = Math.round(((b.rating * b.reviewCount) + stars) / (b.reviewCount + 1) * 10) / 10;
  else b.rating = stars;
  b.reviewCount++;
  db.activityLog.unshift({ studentId:userId, bookTitle:b.title, action:`Reviewed (${stars}★)`, date:nowDate() });
  saveDB(db);
  broadcast('BOOKS_UPDATE', { books:db.books, activityLog:db.activityLog });
  broadcast('USER_UPDATE', { userId });
  res.json({ ok:true });
});

// ── Admin: add book ───────────────────────────────────────
app.post('/api/admin/add-book', (req, res) => {
  const db = loadDB();
  const b = { ...req.body, id:'b'+Date.now(), issuedBy:null, reservedBy:null, lost:false, rating:0, reviewCount:0 };
  db.books.push(b);
  db.activityLog.unshift({ studentId:'admin', bookTitle:b.title, action:'Added to library', date:nowDate() });
  saveDB(db);
  broadcast('BOOKS_UPDATE', { books:db.books, activityLog:db.activityLog });
  res.json({ ok:true });
});

// ── Admin: delete book ────────────────────────────────────
app.post('/api/admin/delete-book', (req, res) => {
  const { bookId } = req.body;
  const db = loadDB();
  const b = db.books.find(x => x.id === bookId);
  if (!b) return res.json({ ok:false });
  if (b.issuedBy) return res.json({ ok:false, error:'Cannot delete an issued book.' });
  db.books = db.books.filter(x => x.id !== bookId);
  Object.values(db.accounts).forEach(a => {
    if (a.role === 'student') {
      a.issued = (a.issued||[]).filter(x => x !== bookId);
      a.reserved = (a.reserved||[]).filter(x => x !== bookId);
    }
  });
  saveDB(db);
  broadcast('BOOKS_UPDATE', { books:db.books, activityLog:db.activityLog });
  res.json({ ok:true });
});

// ── Admin: mark book lost ─────────────────────────────────
app.post('/api/admin/mark-lost', (req, res) => {
  const { bookId } = req.body;
  const db = loadDB();
  const b = db.books.find(x => x.id === bookId);
  if (!b) return res.json({ ok:false });
  const holderId = b.issuedBy;
  b.lost = true;
  b.issuedBy = null;
  b.reservedBy = null;
  if (holderId) {
    const holder = db.accounts[holderId];
    if (holder) {
      holder.issued = (holder.issued||[]).filter(x => x !== bookId);
      holder.reserved = (holder.reserved||[]).filter(x => x !== bookId);
      holder.blocked = true;
      const ledgerEntry = (holder.issueLedger||[]).find(e => e.bookId === bookId && e.status === 'issued');
      if (ledgerEntry) { ledgerEntry.returnDate = nowDate(); ledgerEntry.status = 'lost'; }
      db.activityLog.unshift({ studentId:holderId, bookTitle:b.title, action:'Book marked LOST — account blocked', date:nowDate() });
      broadcast('USER_UPDATE', { userId:holderId });
    }
  }
  db.activityLog.unshift({ studentId:'admin', bookTitle:b.title, action:'Marked as LOST', date:nowDate() });
  saveDB(db);
  broadcast('BOOKS_UPDATE', { books:db.books, activityLog:db.activityLog });
  res.json({ ok:true });
});

// ── Admin: block / unblock student ───────────────────────
app.post('/api/admin/block-student', (req, res) => {
  const { userId, blocked } = req.body;
  const db = loadDB();
  const u = db.accounts[userId];
  if (!u) return res.json({ ok:false });
  u.blocked = blocked;
  if (!blocked) {
    // On unblock, force-return any issued books so they don't stay in limbo
  }
  db.activityLog.unshift({ studentId:'admin', bookTitle:'—', action: blocked ? `Blocked ${userId}` : `Unblocked ${userId}`, date:nowDate() });
  saveDB(db);
  broadcast('USER_UPDATE', { userId });
  broadcast('BOOKS_UPDATE', { books:db.books, activityLog:db.activityLog });
  res.json({ ok:true });
});

// ── WebSocket ─────────────────────────────────────────────
wss.on('connection', ws => {
  console.log(`🔌 Client connected (${wss.clients.size} total)`);
  ws.on('close', () => console.log(`🔌 Client disconnected (${wss.clients.size} remaining)`));
});

// ── Boot ──────────────────────────────────────────────────
initDB();
const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🚀 EduLib running at http://localhost:${PORT}`);
  console.log(`📡 Real-time sync active via WebSocket\n`);
});

// ── Default books ─────────────────────────────────────────
function getDefaultBooks() {
  return [
    {id:'b1',title:'The Alchemist',author:'Paulo Coelho',genre:'Fiction',year:1988,emoji:'⚗️',desc:'A shepherd\'s journey of self-discovery across the Sahara',issuedBy:null,reservedBy:null,lost:false,rating:4.7,reviewCount:3},
    {id:'b2',title:'1984',author:'George Orwell',genre:'Fiction',year:1949,emoji:'👁️',desc:'Dystopian society under the ever-watching Big Brother',issuedBy:null,reservedBy:null,lost:false,rating:4.8,reviewCount:6},
    {id:'b3',title:'Animal Farm',author:'George Orwell',genre:'Fiction',year:1945,emoji:'🐷',desc:'A political allegory about revolution and power',issuedBy:null,reservedBy:null,lost:false,rating:4.6,reviewCount:4},
    {id:'b4',title:'To Kill a Mockingbird',author:'Harper Lee',genre:'Fiction',year:1960,emoji:'🐦',desc:'Racial injustice in the American South',issuedBy:null,reservedBy:null,lost:false,rating:4.8,reviewCount:5},
    {id:'b5',title:'The Great Gatsby',author:'F. Scott Fitzgerald',genre:'Fiction',year:1925,emoji:'🥂',desc:'The American Dream and its hollow pursuit',issuedBy:null,reservedBy:null,lost:false,rating:4.4,reviewCount:4},
    {id:'b6',title:'Of Mice and Men',author:'John Steinbeck',genre:'Fiction',year:1937,emoji:'🐭',desc:'Two workers dream of a better life in Depression-era America',issuedBy:null,reservedBy:null,lost:false,rating:4.5,reviewCount:3},
    {id:'b7',title:'Pride and Prejudice',author:'Jane Austen',genre:'Fiction',year:1813,emoji:'💌',desc:'A classic tale of love, class, and society',issuedBy:null,reservedBy:null,lost:false,rating:4.5,reviewCount:5},
    {id:'b8',title:'Romeo and Juliet',author:'William Shakespeare',genre:'English Literature',year:1597,emoji:'🌹',desc:'The timeless tragedy of two star-crossed lovers',issuedBy:null,reservedBy:null,lost:false,rating:4.3,reviewCount:6},
    {id:'b9',title:'Macbeth',author:'William Shakespeare',genre:'English Literature',year:1606,emoji:'🗡️',desc:'Ambition, guilt, and the corrupting nature of power',issuedBy:null,reservedBy:null,lost:false,rating:4.4,reviewCount:4},
    {id:'b10',title:'The Merchant of Venice',author:'William Shakespeare',genre:'English Literature',year:1600,emoji:'⚖️',desc:'A play about mercy, justice, and prejudice in Venice',issuedBy:null,reservedBy:null,lost:false,rating:4.2,reviewCount:3},
    {id:'b11',title:'Harry Potter & the Philosopher\'s Stone',author:'J.K. Rowling',genre:'Fantasy',year:1997,emoji:'🧙',desc:'The beginning of a magical adventure at Hogwarts',issuedBy:null,reservedBy:null,lost:false,rating:4.9,reviewCount:8},
    {id:'b12',title:'Harry Potter & the Chamber of Secrets',author:'J.K. Rowling',genre:'Fantasy',year:1998,emoji:'🐍',desc:'Harry\'s second year brings dark secrets to Hogwarts',issuedBy:null,reservedBy:null,lost:false,rating:4.8,reviewCount:7},
    {id:'b13',title:'The Hobbit',author:'J.R.R. Tolkien',genre:'Fantasy',year:1937,emoji:'💍',desc:'A hobbit\'s unexpected journey with dwarves and a dragon',issuedBy:null,reservedBy:null,lost:false,rating:4.9,reviewCount:9},
    {id:'b14',title:'The Lion, the Witch & the Wardrobe',author:'C.S. Lewis',genre:'Fantasy',year:1950,emoji:'🦁',desc:'Four children discover the magical world of Narnia',issuedBy:null,reservedBy:null,lost:false,rating:4.7,reviewCount:6},
    {id:'b15',title:'Percy Jackson & the Lightning Thief',author:'Rick Riordan',genre:'Fantasy',year:2005,emoji:'⚡',desc:'A boy discovers he is the son of a Greek god',issuedBy:null,reservedBy:null,lost:false,rating:4.8,reviewCount:8},
    {id:'b16',title:'Dune',author:'Frank Herbert',genre:'Science Fiction',year:1965,emoji:'🌌',desc:'Epic space opera on a harsh desert planet',issuedBy:null,reservedBy:null,lost:false,rating:4.8,reviewCount:5},
    {id:'b17',title:'The Martian',author:'Andy Weir',genre:'Science Fiction',year:2011,emoji:'🚀',desc:'An astronaut stranded alone on Mars must survive',issuedBy:null,reservedBy:null,lost:false,rating:4.7,reviewCount:5},
    {id:'b18',title:'Ender\'s Game',author:'Orson Scott Card',genre:'Science Fiction',year:1985,emoji:'🎮',desc:'A child prodigy trains to fight an alien invasion',issuedBy:null,reservedBy:null,lost:false,rating:4.6,reviewCount:4},
    {id:'b19',title:'The Hitchhiker\'s Guide to the Galaxy',author:'Douglas Adams',genre:'Science Fiction',year:1979,emoji:'🌍',desc:'A hapless Earthling travels the galaxy',issuedBy:null,reservedBy:null,lost:false,rating:4.7,reviewCount:5},
    {id:'b20',title:'Sherlock Holmes — Complete Stories',author:'Arthur Conan Doyle',genre:'Mystery',year:1892,emoji:'🔍',desc:'The legendary detective investigates London\'s strangest cases',issuedBy:null,reservedBy:null,lost:false,rating:4.6,reviewCount:4},
    {id:'b21',title:'And Then There Were None',author:'Agatha Christie',genre:'Mystery',year:1939,emoji:'🏝️',desc:'Ten strangers trapped on an island begin dying one by one',issuedBy:null,reservedBy:null,lost:false,rating:4.8,reviewCount:6},
    {id:'b22',title:'Murder on the Orient Express',author:'Agatha Christie',genre:'Mystery',year:1934,emoji:'🚂',desc:'Hercule Poirot investigates a murder on a snowbound train',issuedBy:null,reservedBy:null,lost:false,rating:4.7,reviewCount:5},
    {id:'b23',title:'The Da Vinci Code',author:'Dan Brown',genre:'Mystery',year:2003,emoji:'🗝️',desc:'A thrilling religious conspiracy across Europe',issuedBy:null,reservedBy:null,lost:false,rating:4.2,reviewCount:5},
    {id:'b24',title:'Robinson Crusoe',author:'Daniel Defoe',genre:'Adventure',year:1719,emoji:'🏖️',desc:'A shipwrecked sailor survives alone on a deserted island',issuedBy:null,reservedBy:null,lost:false,rating:4.2,reviewCount:3},
    {id:'b25',title:'Treasure Island',author:'Robert Louis Stevenson',genre:'Adventure',year:1883,emoji:'🗺️',desc:'A young boy sails with pirates in search of buried treasure',issuedBy:null,reservedBy:null,lost:false,rating:4.4,reviewCount:4},
    {id:'b26',title:'Around the World in 80 Days',author:'Jules Verne',genre:'Adventure',year:1872,emoji:'🌏',desc:'A gentleman bets he can circumnavigate the globe in 80 days',issuedBy:null,reservedBy:null,lost:false,rating:4.5,reviewCount:4},
    {id:'b27',title:'The Call of the Wild',author:'Jack London',genre:'Adventure',year:1903,emoji:'🐺',desc:'A domesticated dog transforms in the Alaskan wilderness',issuedBy:null,reservedBy:null,lost:false,rating:4.4,reviewCount:3},
    {id:'b28',title:'Sapiens: A Brief History of Humankind',author:'Yuval Noah Harari',genre:'History',year:2011,emoji:'🦴',desc:'How Homo sapiens came to rule the world',issuedBy:null,reservedBy:null,lost:false,rating:4.7,reviewCount:6},
    {id:'b29',title:'India: A History',author:'John Keay',genre:'History',year:2000,emoji:'🇮🇳',desc:'Five thousand years of Indian history',issuedBy:null,reservedBy:null,lost:false,rating:4.5,reviewCount:3},
    {id:'b30',title:'Freedom at Midnight',author:'Collins & Lapierre',genre:'History',year:1975,emoji:'🕛',desc:'The dramatic story of India\'s independence',issuedBy:null,reservedBy:null,lost:false,rating:4.7,reviewCount:4},
    {id:'b31',title:'The Discovery of India',author:'Jawaharlal Nehru',genre:'History',year:1946,emoji:'✍️',desc:'Nehru reflects on India\'s heritage while imprisoned',issuedBy:null,reservedBy:null,lost:false,rating:4.6,reviewCount:4},
    {id:'b32',title:'A Brief History of Time',author:'Stephen Hawking',genre:'Science',year:1988,emoji:'🔭',desc:'From the Big Bang to black holes explained for everyone',issuedBy:null,reservedBy:null,lost:false,rating:4.5,reviewCount:4},
    {id:'b33',title:'The Selfish Gene',author:'Richard Dawkins',genre:'Science',year:1976,emoji:'🧬',desc:'How genes drive evolution and animal behaviour',issuedBy:null,reservedBy:null,lost:false,rating:4.5,reviewCount:3},
    {id:'b34',title:'Cosmos',author:'Carl Sagan',genre:'Science',year:1980,emoji:'🌠',desc:'A personal voyage through the universe and human history',issuedBy:null,reservedBy:null,lost:false,rating:4.8,reviewCount:5},
    {id:'b35',title:'Wings of Fire',author:'A.P.J. Abdul Kalam',genre:'Biography',year:1999,emoji:'🔥',desc:'The inspiring autobiography of India\'s Missile Man',issuedBy:null,reservedBy:null,lost:false,rating:4.9,reviewCount:10},
    {id:'b36',title:'My Experiments with Truth',author:'Mahatma Gandhi',genre:'Biography',year:1927,emoji:'🕊️',desc:'Gandhi\'s autobiography and path to nonviolent resistance',issuedBy:null,reservedBy:null,lost:false,rating:4.7,reviewCount:6},
    {id:'b37',title:'Steve Jobs',author:'Walter Isaacson',genre:'Biography',year:2011,emoji:'🍎',desc:'The life of Apple\'s visionary and difficult founder',issuedBy:null,reservedBy:null,lost:false,rating:4.4,reviewCount:3},
    {id:'b38',title:'Long Walk to Freedom',author:'Nelson Mandela',genre:'Biography',year:1994,emoji:'✊',desc:'Mandela\'s memoir from activist to South African president',issuedBy:null,reservedBy:null,lost:false,rating:4.8,reviewCount:5},
    {id:'b39',title:'Atomic Habits',author:'James Clear',genre:'Self-Help',year:2018,emoji:'⚡',desc:'How tiny changes lead to remarkable results',issuedBy:null,reservedBy:null,lost:false,rating:4.8,reviewCount:7},
    {id:'b40',title:'The 7 Habits of Highly Effective People',author:'Stephen R. Covey',genre:'Self-Help',year:1989,emoji:'🎯',desc:'Principles for personal and professional effectiveness',issuedBy:null,reservedBy:null,lost:false,rating:4.6,reviewCount:4},
    {id:'b41',title:'Who Moved My Cheese?',author:'Spencer Johnson',genre:'Self-Help',year:1998,emoji:'🧀',desc:'A simple parable about dealing with change in life',issuedBy:null,reservedBy:null,lost:false,rating:4.3,reviewCount:3},
    {id:'b42',title:'Sophie\'s World',author:'Jostein Gaarder',genre:'Philosophy',year:1991,emoji:'🌀',desc:'A novel that is also a history of Western philosophy',issuedBy:null,reservedBy:null,lost:false,rating:4.6,reviewCount:4},
    {id:'b43',title:'Meditations',author:'Marcus Aurelius',genre:'Philosophy',year:180,emoji:'🏛️',desc:'Personal writings of the Roman emperor on Stoic philosophy',issuedBy:null,reservedBy:null,lost:false,rating:4.7,reviewCount:5},
    {id:'b44',title:'RD Sharma — Mathematics Class 10',author:'R.D. Sharma',genre:'CBSE Guide',year:2024,emoji:'📐',desc:'Comprehensive maths guide with solved examples for Class 10 CBSE',issuedBy:null,reservedBy:null,lost:false,rating:4.8,reviewCount:12},
    {id:'b45',title:'RD Sharma — Mathematics Class 9',author:'R.D. Sharma',genre:'CBSE Guide',year:2024,emoji:'📏',desc:'Complete Class 9 mathematics with step-by-step solutions',issuedBy:null,reservedBy:null,lost:false,rating:4.7,reviewCount:9},
    {id:'b46',title:'RD Sharma — Mathematics Class 11',author:'R.D. Sharma',genre:'CBSE Guide',year:2024,emoji:'🔢',desc:'Higher secondary mathematics for Science stream students',issuedBy:null,reservedBy:null,lost:false,rating:4.8,reviewCount:8},
    {id:'b47',title:'RD Sharma — Mathematics Class 12',author:'R.D. Sharma',genre:'CBSE Guide',year:2024,emoji:'∫',desc:'Board exam preparation with calculus and algebra',issuedBy:null,reservedBy:null,lost:false,rating:4.9,reviewCount:14},
    {id:'b48',title:'Oswaal CBSE Question Bank — Class 10 Science',author:'Oswaal Editorial Board',genre:'CBSE Guide',year:2024,emoji:'🔬',desc:'Chapter-wise question bank with previous year papers',issuedBy:null,reservedBy:null,lost:false,rating:4.7,reviewCount:11},
    {id:'b49',title:'Oswaal CBSE Question Bank — Class 10 Maths',author:'Oswaal Editorial Board',genre:'CBSE Guide',year:2024,emoji:'🧮',desc:'Fully solved practice questions with CBSE marking schemes',issuedBy:null,reservedBy:null,lost:false,rating:4.8,reviewCount:13},
    {id:'b50',title:'Oswaal CBSE Question Bank — Class 12 Physics',author:'Oswaal Editorial Board',genre:'CBSE Guide',year:2024,emoji:'⚛️',desc:'Concept maps, MCQs, and board exam papers for Physics',issuedBy:null,reservedBy:null,lost:false,rating:4.7,reviewCount:9},
    {id:'b51',title:'Oswaal CBSE Question Bank — Class 12 Chemistry',author:'Oswaal Editorial Board',genre:'CBSE Guide',year:2024,emoji:'🧪',desc:'Comprehensive revision with mind maps and solved papers',issuedBy:null,reservedBy:null,lost:false,rating:4.6,reviewCount:8},
    {id:'b52',title:'Oswaal CBSE Question Bank — Class 12 Biology',author:'Oswaal Editorial Board',genre:'CBSE Guide',year:2024,emoji:'🌿',desc:'Diagram-based questions and NCERT solutions for Biology',issuedBy:null,reservedBy:null,lost:false,rating:4.6,reviewCount:7},
    {id:'b53',title:'Oswaal CBSE Sample Papers — Class 10',author:'Oswaal Editorial Board',genre:'CBSE Guide',year:2024,emoji:'📋',desc:'15 sample papers per subject with detailed explanations',issuedBy:null,reservedBy:null,lost:false,rating:4.7,reviewCount:10},
    {id:'b54',title:'HC Verma — Concepts of Physics Vol. 1',author:'H.C. Verma',genre:'Physics',year:2020,emoji:'🔭',desc:'Fundamental physics with rich problem sets for Class 11–12',issuedBy:null,reservedBy:null,lost:false,rating:4.9,reviewCount:15},
    {id:'b55',title:'HC Verma — Concepts of Physics Vol. 2',author:'H.C. Verma',genre:'Physics',year:2020,emoji:'💡',desc:'Electricity, magnetism, optics, and modern physics',issuedBy:null,reservedBy:null,lost:false,rating:4.9,reviewCount:13},
    {id:'b56',title:'NCERT Exemplar — Mathematics Class 10',author:'NCERT',genre:'Mathematics',year:2024,emoji:'📘',desc:'Higher-order thinking questions beyond standard NCERT',issuedBy:null,reservedBy:null,lost:false,rating:4.6,reviewCount:7},
    {id:'b57',title:'NCERT Exemplar — Science Class 10',author:'NCERT',genre:'Science',year:2024,emoji:'🔬',desc:'Advanced HOTS problems for Physics, Chemistry, and Biology',issuedBy:null,reservedBy:null,lost:false,rating:4.5,reviewCount:6},
    {id:'b58',title:'SL Arora — New Simplified Physics Class 12',author:'S.L. Arora',genre:'Physics',year:2024,emoji:'🌊',desc:'Simplified explanations with diagrams and numericals',issuedBy:null,reservedBy:null,lost:false,rating:4.7,reviewCount:8},
    {id:'b59',title:'Wren & Martin — High School English Grammar',author:'P.C. Wren & H. Martin',genre:'English Literature',year:2018,emoji:'📖',desc:'The gold standard English grammar guide for school students',issuedBy:null,reservedBy:null,lost:false,rating:4.8,reviewCount:11},
    {id:'b60',title:'Together with Social Science — Class 10',author:'Rachna Sagar',genre:'Social Studies',year:2024,emoji:'🌐',desc:'Chapter-wise notes and question papers for CBSE SST',issuedBy:null,reservedBy:null,lost:false,rating:4.4,reviewCount:5},
  ];
}
