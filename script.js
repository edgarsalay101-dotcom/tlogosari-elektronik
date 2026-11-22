'use strict';
/* Tlogosari Elektronik – logika panel penjual (terhubung ke Supabase)
   Butuh: config.js (berisi `db`) dan tabel/view dari 01_skema.sql */

/* ============ Util ============ */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rp = n => 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID');
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const ymd = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const today = () => ymd(new Date());
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return ymd(d); };
const tgl = iso => { const [, m, d] = String(iso).slice(0, 10).split('-'); return (+d) + ' ' + BULAN[+m - 1]; };
const byId = (arr, id) => arr.find(x => x.id === id);
const opts = (arr, key = 'nama') => arr.map(x => `<option value="${x.id}">${esc(x[key])}</option>`).join('');
const sum = (arr, f) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);

/* ============ Data (diambil dari Supabase) ============ */
let S = { kategori: [], supplier: [], pelanggan: [], produk: [], ulasan: [], status: [], tren: [], riwayat: [] };
let filterKat = 0, tabMaster = 'produk', editing = null;
let bacaSaja = true;   // true = akun tamu (hanya melihat), false = akun penjual

async function ambil(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

async function muatData() {
  const [kategori, supplier, pelanggan, produk, ulasan, status, tren, riwayat] = await Promise.all([
    ambil(db.from('kategori').select('*').order('id')),
    ambil(db.from('supplier').select('*').order('id')),
    ambil(db.from('pelanggan').select('*').order('id')),
    ambil(db.from('produk').select('*').order('id')),
    ambil(db.from('ulasan').select('*').order('id', { ascending: false })),
    ambil(db.from('v_status_stok').select('*')),
    ambil(db.from('v_tren_penjualan').select('*').order('blok')),
    ambil(db.from('v_riwayat').select('*')
      .order('tanggal', { ascending: false }).order('dibuat_pada', { ascending: false }).order('id', { ascending: false }).limit(8))
  ]);
  S = { kategori, supplier, pelanggan, produk, ulasan, status, tren, riwayat };
}

async function refresh() {
  try { await muatData(); renderAll(); }
  catch (e) { console.error(e); toast('Gagal memuat data: ' + (e.message || e), true); }
}

/* ============ Halaman 1: Ringkasan ============ */
const LABEL = { perlu_restock: 'Perlu restock', aman: 'Aman', stok_berlebih: 'Stok berlebih' };
const KELAS = { perlu_restock: 'restock', aman: 'aman', stok_berlebih: 'lebih' };
const kpi = (l, v, n) => `<div class="card kpi"><span class="muted">${l}</span><strong>${v}</strong>${n}</div>`;
const WARNA = {
  1: { c: '#D97706', t: '#B45309', d: '' },
  2: { c: '#2563EB', t: '#1D4ED8', d: '' },
  3: { c: '#475569', t: '#475569', d: '7 5' }
};

function saran(r) {
  if (r.status === 'perlu_restock') return r.saran_pesan > 0 ? `Pesan ±${r.saran_pesan} unit` : 'Stok kosong, segera pesan';
  if (r.status === 'stok_berlebih') return (r.habis_dalam_hari == null || r.habis_dalam_hari > 180) ? 'Tunda pembelian, pertimbangkan promo' : 'Tunda pembelian';
  return 'Pertahankan';
}

function renderRingkasan() {
  $('#periode').textContent = `${tgl(addDays(today(), -29))} – ${tgl(today())} · 30 hari terakhir`;
  $('#filter-kategori').innerHTML = [{ id: 0, nama: 'Semua' }, ...S.kategori]
    .map(k => `<button class="chip" type="button" data-kat="${k.id}" aria-pressed="${k.id === filterKat}">${esc(k.nama)}</button>`).join('');

  const rows = S.status.filter(r => !filterKat || r.kategori_id === filterKat);
  const unit = sum(rows, r => r.terjual_30);
  const nTrx = sum(rows, r => r.transaksi_30);
  const nR = rows.filter(r => r.status === 'perlu_restock').length;
  const nL = rows.filter(r => r.status === 'stok_berlebih').length;

  $('#kpis').innerHTML =
    kpi('Total penjualan', rp(sum(rows, r => r.omzet_30)), `<span class="muted">${unit} unit terjual</span>`) +
    kpi('Jumlah transaksi', nTrx, `<span class="muted">rata-rata ${(nTrx / 30).toLocaleString('id-ID', { maximumFractionDigits: 1 })} per hari</span>`) +
    kpi('Produk perlu restock', nR, '<span class="badge b-restock">Stok habis &lt; 14 hari</span>') +
    kpi('Produk stok berlebih', nL, '<span class="badge b-lebih">Stok &gt; 60 hari penjualan</span>');

  renderChart();

  const top = rows.filter(r => r.terjual_30 > 0).sort((a, b) => b.terjual_30 - a.terjual_30).slice(0, 5);
  const mx = top.length ? top[0].terjual_30 : 1;
  $('#terlaris').innerHTML = top.length
    ? top.map(r => `<div class="bar-row"><span>${esc(r.produk)}</span><div class="track"><div class="fill" style="width:${Math.round(r.terjual_30 / mx * 100)}%"></div></div><b>${r.terjual_30}</b></div>`).join('')
    : '<p class="muted">Belum ada penjualan pada periode ini.</p>';

  const urut = { perlu_restock: 0, aman: 1, stok_berlebih: 2 };
  const hari = r => r.habis_dalam_hari == null ? Infinity : r.habis_dalam_hari;
  const tabel = [...rows].sort((a, b) => urut[a.status] - urut[b.status] || (hari(a) === hari(b) ? 0 : hari(a) < hari(b) ? -1 : 1));
  $('#tbody-stok').innerHTML = tabel.length
    ? tabel.map(r => `<tr>
        <td>${esc(r.produk)}<br><span class="muted sm">${esc(r.kategori)}</span></td>
        <td>${r.stok}</td><td>${r.terjual_30}</td>
        <td>${r.habis_dalam_hari == null ? '—' : '±' + r.habis_dalam_hari + ' hari'}</td>
        <td><span class="badge b-${KELAS[r.status]}">${LABEL[r.status]}</span></td>
        <td>${saran(r)}</td></tr>`).join('')
    : '<tr><td colspan="6" class="empty">Belum ada produk. Tambahkan lewat Data Master.</td></tr>';
}

function renderChart() {
  const kats = S.kategori.filter(k => !filterKat || k.id === filterKat);
  const series = kats.map(k => {
    const a = Array(10).fill(0);
    S.tren.filter(t => t.kategori_id === k.id).forEach(t => { if (t.blok >= 0 && t.blok < 10) a[t.blok] = t.terjual; });
    return { k, a };
  });
  const semuaNol = series.every(s => s.a.every(v => v === 0));
  const max = Math.max(1, ...series.flatMap(s => s.a));
  const step = max <= 30 ? 10 : max <= 60 ? 20 : max <= 150 ? 50 : Math.ceil(max / 4 / 50) * 50;
  const top = Math.ceil(max / step) * step;
  const L = 40, R = 620, T = 20, B = 200;
  const X = i => L + i * (R - L) / 9, Y = v => B - v / top * (B - T);

  let g = '';
  for (let v = 0; v <= top; v += step)
    g += `<line x1="${L}" x2="${R}" y1="${Y(v)}" y2="${Y(v)}" stroke="#E1E5EB"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end" font-size="12" fill="#5B6675">${v}</text>`;
  const contoh = S.tren.filter(t => series.length && t.kategori_id === series[0].k.id);
  [0, 3, 6, 9].forEach(i => {
    const b = contoh.find(t => t.blok === i);
    if (b) g += `<text x="${X(i)}" y="222" text-anchor="middle" font-size="12" fill="#5B6675">${tgl(b.tanggal_blok)}</text>`;
  });

  const labels = [];
  series.forEach(s => {
    const w = WARNA[s.k.id] || WARNA[3];
    g += `<polyline fill="none" stroke="${w.c}" stroke-width="3" stroke-linejoin="round" ${w.d ? `stroke-dasharray="${w.d}"` : ''} points="${s.a.map((v, i) => X(i).toFixed(1) + ',' + Y(v).toFixed(1)).join(' ')}"/>`;
    labels.push({ y: Y(s.a[9]) + 4, t: s.k.nama.replace('Peralatan ', ''), c: w.t });
  });
  labels.sort((a, b) => a.y - b.y).forEach((l, i, arr) => {
    if (i && l.y - arr[i - 1].y < 16) l.y = arr[i - 1].y + 16;
    g += `<text x="${R + 10}" y="${l.y}" font-size="12" font-weight="600" fill="${l.c}">${esc(l.t)}</text>`;
  });
  $('#chart').innerHTML = `<svg viewBox="0 0 720 236" role="img" aria-label="Grafik garis penjualan per kategori selama 30 hari terakhir">${g}</svg>`;

  const arah = s => {
    const a = s.a.slice(0, 5).reduce((x, y) => x + y, 0), b = s.a.slice(5).reduce((x, y) => x + y, 0);
    if (a + b === 0) return 'belum ada penjualan';
    return b > a * 1.15 ? 'naik' : b < a * .85 ? 'turun' : 'datar';
  };
  $('#insight').textContent = semuaNol
    ? 'Belum ada penjualan pada periode ini.'
    : 'Unit terjual per 3 hari. ' + series.map(s => `${s.k.nama.replace('Peralatan ', '')} ${arah(s)}`).join(', ') + '.';
}

/* ============ Halaman 2: Barang masuk & keluar ============ */
function fillSelects() {
  const set = (sel, html) => {
    const el = $(sel), v = el.value;
    el.innerHTML = html;
    if (v && [...el.options].some(o => o.value === v)) el.value = v;
  };
  set('#form-masuk [name=pihak]', opts(S.supplier));
  set('#form-keluar [name=pihak]', opts(S.pelanggan));
  set('#form-masuk [name=produk]', opts(S.produk));
  set('#form-keluar [name=produk]', opts(S.produk));
}

function setHarga(jenis, paksa) {
  const f = $('#form-' + jenis).elements;
  const p = byId(S.produk, +f.produk.value);
  if (p && (paksa || f.harga.value === '')) f.harga.value = Number(jenis === 'masuk' ? p.harga_beli : p.harga_jual);
}

function hint(jenis) {
  const f = $('#form-' + jenis).elements, el = $('#hint-' + jenis);
  const p = byId(S.produk, +f.produk.value);
  if (!p) { el.textContent = 'Tambahkan produk di Data Master dulu.'; return; }
  const n = parseInt(f.jumlah.value, 10) || 0;
  const after = p.stok + (jenis === 'masuk' ? n : -n);
  let h = `Stok saat ini ${p.stok} unit`;
  if (n > 0) {
    if (after < 0) h += '<span class="badge b-restock">Stok tidak cukup</span>';
    else {
      h += `, setelah input menjadi <b>${after} unit</b>`;
      if (jenis === 'keluar') {
        const st = S.status.find(r => r.produk_id === p.id);
        const t = st ? st.terjual_30 : 0;
        if (t > 0) {
          const hari = after / (t / 30);
          if (hari < 14) h += `<span class="badge b-restock">Habis ±${Math.round(hari)} hari, perlu restock</span>`;
        }
      }
    }
  }
  el.innerHTML = h;
}

async function submitTrx(e, jenis) {
  e.preventDefault();
  if (bacaSaja) { toast('Mode lihat saja: akun ini tidak bisa mengubah data.', true); return; }
  const form = e.target, el = form.elements;
  const p = byId(S.produk, +el.produk.value);
  const jml = parseInt(el.jumlah.value, 10), harga = parseFloat(el.harga.value);
  if (!p || !el.tanggal.value || !(jml > 0) || el.harga.value === '' || !(harga >= 0)) { toast('Lengkapi semua kolom dengan benar.', true); return; }
  if (el.tanggal.value > today()) { toast('Tanggal tidak boleh di masa depan.', true); return; }
  if (jenis === 'keluar' && jml > p.stok) { toast(`Stok ${p.nama} hanya ${p.stok} unit.`, true); return; }

  const baris = jenis === 'masuk'
    ? { tanggal: el.tanggal.value, supplier_id: +el.pihak.value, produk_id: p.id, jumlah: jml, harga_beli: harga }
    : { tanggal: el.tanggal.value, pelanggan_id: +el.pihak.value, produk_id: p.id, jumlah: jml, harga_jual: harga };
  const tombol = form.querySelector('button[type=submit]');
  tombol.disabled = true;
  const ok = await tulis(db.from(jenis === 'masuk' ? 'proses_inbound' : 'transaksi').insert(baris),
    jenis === 'masuk' ? 'Barang masuk tersimpan.' : 'Barang keluar tersimpan.');
  tombol.disabled = false;
  if (ok) { el.jumlah.value = ''; hint(jenis); }
}

function renderRiwayat() {
  $('#tbody-riwayat').innerHTML = S.riwayat.length
    ? S.riwayat.map(t => `<tr><td>${tgl(t.tanggal)}</td><td><span class="badge b-${t.jenis}">${t.jenis === 'masuk' ? 'Masuk' : 'Keluar'}</span></td>
        <td>${esc(t.produk)}</td><td>${t.jumlah}</td><td>${esc(t.pihak)}</td><td>${t.stok_setelah}</td></tr>`).join('')
    : '<tr><td colspan="6" class="empty">Belum ada transaksi.</td></tr>';
}

/* ============ Halaman 3: Data master ============ */
const rating = [5, 4, 3, 2, 1].map(n => ({ id: n, nama: n + ' dari 5' }));
const MASTER = {
  produk: {
    judul: 'Produk', tambah: 'Tambah Produk',
    kolom: ['Produk', 'Kategori', 'Supplier', 'Harga beli', 'Harga jual', 'Stok'],
    baris: p => [esc(p.nama), esc((byId(S.kategori, p.kategori_id) || {}).nama || '—'), esc((byId(S.supplier, p.supplier_id) || {}).nama || '—'), rp(p.harga_beli), rp(p.harga_jual), p.stok],
    field: e => [
      { n: 'nama', l: 'Nama produk', t: 'text', v: e && e.nama, full: 1 },
      { n: 'kategori_id', l: 'Kategori', t: 'select', o: S.kategori, num: 1, v: e && e.kategori_id },
      { n: 'supplier_id', l: 'Supplier', t: 'select', o: S.supplier, num: 1, v: e && e.supplier_id },
      { n: 'harga_beli', l: 'Harga beli (Rp)', t: 'number', num: 1, v: e ? Number(e.harga_beli) : 0 },
      { n: 'harga_jual', l: 'Harga jual (Rp)', t: 'number', num: 1, v: e ? Number(e.harga_jual) : 0 },
      { n: 'stok', l: e ? 'Stok (diubah lewat input barang)' : 'Stok awal (unit)', t: 'number', num: 1, v: e ? e.stok : 0, off: !!e }
    ]
  },
  supplier: {
    judul: 'Supplier', tambah: 'Tambah Supplier',
    kolom: ['Supplier', 'Telepon', 'Alamat', 'Jumlah produk'],
    baris: s => [esc(s.nama), esc(s.telepon || '—'), esc(s.alamat || '—'), S.produk.filter(p => p.supplier_id === s.id).length],
    field: e => [
      { n: 'nama', l: 'Nama supplier', t: 'text', v: e && e.nama },
      { n: 'telepon', l: 'Telepon', t: 'tel', v: e && e.telepon, opt: 1 },
      { n: 'alamat', l: 'Alamat', t: 'text', v: e && e.alamat, opt: 1, full: 1 }
    ]
  },
  pelanggan: {
    judul: 'Pelanggan', tambah: 'Tambah Pelanggan',
    kolom: ['Pelanggan', 'Telepon', 'Alamat'],
    baris: c => [esc(c.nama), esc(c.telepon || '—'), esc(c.alamat || '—')],
    field: e => [
      { n: 'nama', l: 'Nama pelanggan', t: 'text', v: e && e.nama },
      { n: 'telepon', l: 'Telepon', t: 'tel', v: e && e.telepon, opt: 1 },
      { n: 'alamat', l: 'Alamat', t: 'text', v: e && e.alamat, opt: 1, full: 1 }
    ]
  },
  ulasan: {
    judul: 'Ulasan', tambah: 'Tambah Ulasan',
    kolom: ['Produk', 'Pelanggan', 'Rating', 'Komentar'],
    baris: u => [esc((byId(S.produk, u.produk_id) || {}).nama || '—'), esc((byId(S.pelanggan, u.pelanggan_id) || {}).nama || '—'), '★'.repeat(u.rating) + '☆'.repeat(5 - u.rating) + ` (${u.rating}/5)`, esc(u.komentar || '—')],
    field: e => [
      { n: 'produk_id', l: 'Produk', t: 'select', o: S.produk, num: 1, v: e && e.produk_id },
      { n: 'pelanggan_id', l: 'Pelanggan', t: 'select', o: S.pelanggan, num: 1, v: e && e.pelanggan_id },
      { n: 'rating', l: 'Rating', t: 'select', o: rating, num: 1, v: e && e.rating },
      { n: 'komentar', l: 'Komentar', t: 'textarea', v: e && e.komentar, opt: 1, full: 1 }
    ]
  }
};

function renderMaster() {
  $('#tabs-master').innerHTML = Object.entries(MASTER)
    .map(([k, m]) => `<button class="chip" type="button" data-tab="${k}" aria-pressed="${k === tabMaster}">${m.judul}</button>`).join('');
  const m = MASTER[tabMaster];
  $('#btn-tambah').textContent = '+ ' + m.tambah;
  $('#btn-tambah').hidden = bacaSaja;
  $('#thead-master').innerHTML = '<tr>' + m.kolom.map(c => `<th>${c}</th>`).join('') + (bacaSaja ? '' : '<th>Aksi</th>') + '</tr>';
  const data = S[tabMaster];
  $('#tbody-master').innerHTML = data.length
    ? data.map(x => `<tr>${m.baris(x).map(c => `<td>${c}</td>`).join('')}${bacaSaja ? '' : `<td><button class="aksi" type="button" data-edit="${x.id}">Ubah</button></td>`}</tr>`).join('')
    : `<tr><td colspan="${m.kolom.length + (bacaSaja ? 0 : 1)}" class="empty">Belum ada data ${m.judul.toLowerCase()}. Klik “${m.tambah}” untuk menambahkan.</td></tr>`;
}

function bukaDialog(item) {
  if (bacaSaja) { toast('Mode lihat saja: akun ini tidak bisa mengubah data.', true); return; }
  editing = item || null;
  const m = MASTER[tabMaster], fields = m.field(editing);
  $('#dlg-judul').textContent = (item ? 'Ubah ' : 'Tambah ') + m.judul.toLowerCase();
  $('#dlg-error').textContent = '';
  $('#dlg-fields').innerHTML = fields.map(f => {
    const st = f.full ? ' style="grid-column:1/-1"' : '';
    const req = f.opt ? '' : ' required';
    let c;
    if (f.t === 'select') c = `<select name="${f.n}"${req}>${opts(f.o)}</select>`;
    else if (f.t === 'textarea') c = `<textarea name="${f.n}">${esc(f.v || '')}</textarea>`;
    else c = `<input type="${f.t}" name="${f.n}" value="${esc(f.v ?? '')}"${req}${f.t === 'number' ? ' min="0" step="1"' : ''}${f.off ? ' disabled' : ''}>`;
    return `<label class="field"${st}><span>${f.l}</span>${c}</label>`;
  }).join('');
  fields.forEach(f => { if (f.t === 'select' && f.v != null) $(`#form-master [name=${f.n}]`).value = String(f.v); });
  $('#dlg').showModal();
}

async function simpanMaster(e) {
  e.preventDefault();
  const err = msg => { $('#dlg-error').textContent = msg; };
  const fields = MASTER[tabMaster].field(editing), obj = {};
  for (const f of fields) {
    if (f.off) continue;
    const el = $(`#form-master [name=${f.n}]`);
    let v = el.value.trim();
    if (!f.opt && v === '') { err(`Isi kolom ${f.l.toLowerCase()}.`); el.focus(); return; }
    if (f.num) {
      v = Number(v);
      if (!Number.isFinite(v) || v < 0) { err(`Kolom ${f.l.toLowerCase()} harus berupa angka 0 atau lebih.`); el.focus(); return; }
    } else if (v === '') v = null;
    obj[f.n] = v;
  }
  const tombol = e.target.querySelector('button[type=submit]');
  tombol.disabled = true;
  const tabel = db.from(tabMaster);
  const ok = await tulis(editing ? tabel.update(obj).eq('id', editing.id) : tabel.insert(obj), 'Data tersimpan.');
  tombol.disabled = false;
  if (ok) $('#dlg').close();
}

/* ============ Simpan ke database ============ */
async function tulis(permintaan, pesanOk) {
  const { error } = await permintaan;
  if (error) { toast(error.message, true); return false; }
  await refresh();
  if (pesanOk) toast(pesanOk);
  return true;
}

/* ============ Umum ============ */
let tm;
function toast(msg, err) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('err', !!err);
  t.classList.add('show');
  clearTimeout(tm);
  tm = setTimeout(() => t.classList.remove('show'), 3600);
}

function route() {
  const v = (location.hash || '#ringkasan').slice(1);
  const view = ['ringkasan', 'transaksi', 'master'].includes(v) ? v : 'ringkasan';
  $$('.view').forEach(s => { s.hidden = s.id !== view; });
  $$('.nav a').forEach(a => {
    if (a.dataset.view === view) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
}

function renderAll() {
  fillSelects();
  ['masuk', 'keluar'].forEach(j => {
    const f = $('#form-' + j).elements;
    if (!f.tanggal.value) f.tanggal.value = today();
    f.tanggal.max = today();
    setHarga(j);
    hint(j);
  });
  renderRingkasan();
  renderRiwayat();
  renderMaster();
}

/* ============ Login / logout ============ */
// Akun penjual = punya peran "penjual" (diatur lewat 05_mode_tamu.sql). Selain itu = hanya melihat.
function aturPeran(user) {
  const peran = user && user.app_metadata ? user.app_metadata.role : null;
  bacaSaja = peran !== 'penjual';
  $('#tag-tamu').hidden = !bacaSaja;
  $('#transaksi .row').hidden = bacaSaja;
}

function tampilLogin(pesan) {
  $('#app').hidden = true;
  $('#login-layar').hidden = false;
  $('#login-error').textContent = pesan || '';
}

async function masuk() {
  $('#login-layar').hidden = true;
  $('#app').hidden = false;
  route();
  await refresh();
}

async function mulai() {
  if (typeof db === 'undefined') {
    tampilLogin('Koneksi belum siap. Isi URL dan key di config.js dengan benar, lalu muat ulang halaman.');
    return;
  }
  const { data } = await db.auth.getSession();
  if (data.session) { aturPeran(data.session.user); await masuk(); } else tampilLogin();
  db.auth.onAuthStateChange(evt => { if (evt === 'SIGNED_OUT') tampilLogin(); });
}

$('#form-login').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target.elements, tombol = e.target.querySelector('button[type=submit]');
  if (typeof db === 'undefined') { tampilLogin('Koneksi belum siap. Periksa config.js.'); return; }
  if (!f.email.value.trim() || !f.password.value) { $('#login-error').textContent = 'Isi email dan kata sandi.'; return; }
  tombol.disabled = true;
  const { data, error } = await db.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
  tombol.disabled = false;
  if (error) { $('#login-error').textContent = 'Email atau kata sandi salah.'; return; }
  f.password.value = '';
  aturPeran(data.user);
  await masuk();
});

$('#btn-keluar').addEventListener('click', async () => {
  await db.auth.signOut();
  S = { kategori: [], supplier: [], pelanggan: [], produk: [], ulasan: [], status: [], tren: [], riwayat: [] };
  tampilLogin();
});

/* ============ Event ============ */
document.addEventListener('click', e => {
  const kat = e.target.closest('[data-kat]');
  if (kat) { filterKat = +kat.dataset.kat; renderRingkasan(); const b = $(`[data-kat="${filterKat}"]`); if (b) b.focus(); return; }
  const tab = e.target.closest('[data-tab]');
  if (tab) { tabMaster = tab.dataset.tab; renderMaster(); const b = $(`[data-tab="${tabMaster}"]`); if (b) b.focus(); return; }
  const ed = e.target.closest('[data-edit]');
  if (ed) bukaDialog(byId(S[tabMaster], +ed.dataset.edit));
});

['masuk', 'keluar'].forEach(j => {
  const f = $('#form-' + j);
  f.addEventListener('submit', e => submitTrx(e, j));
  f.elements.produk.addEventListener('change', () => { setHarga(j, true); hint(j); });
  f.elements.jumlah.addEventListener('input', () => hint(j));
});

$('#btn-tambah').addEventListener('click', () => bukaDialog(null));
$('#form-master').addEventListener('submit', simpanMaster);
$('#dlg-batal').addEventListener('click', () => $('#dlg').close());
window.addEventListener('hashchange', route);

mulai();