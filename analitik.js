'use strict';
/* Analisis penjualan, keuangan, dan popup stok. Memakai $, rp, S, dll. dari script.js */
let TRX = { jual: [], beli: [], galat: '' };
const PER = {};
const MODE = { hari: 'Harian', minggu: 'Mingguan', bulan: 'Bulanan', tahun: 'Tahunan', custom: 'Custom' };

async function semuaBaris(tabel) {
  let out = [];
  for (let i = 0; ; i += 1000) {
    const d = await ambil(db.from(tabel).select('*').order('id').range(i, i + 999));
    out = out.concat(d);
    if (d.length < 1000) return out;
  }
}
async function muatTransaksi() {
  try {
    const [jual, beli] = await Promise.all([semuaBaris('transaksi'), semuaBaris('proses_inbound')]);
    TRX = { jual, beli, galat: '' };
  } catch (e) { TRX = { jual: [], beli: [], galat: e.message || String(e) }; }
}

/* ---- Tanggal (dihitung dalam UTC agar tidak bergeser) ---- */
const D = s => new Date(s + 'T00:00:00Z');
const iso = d => d.toISOString().slice(0, 10);
const geser = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const awalBulan = (s, n = 0) => { const d = D(s); return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1))); };
const akhirBulan = s => geser(awalBulan(s, 1), -1);
const senin = s => geser(s, -((D(s).getUTCDay() + 6) % 7));
const selisih = (a, b) => Math.round((D(b) - D(a)) / 864e5);
const fmt = s => `${s.slice(8, 10)} ${BULAN[+s.slice(5, 7) - 1]} ${s.slice(0, 4)}`;
const tahunData = () => [...new Set([...TRX.jual, ...TRX.beli].map(t => t.tanggal.slice(0, 4)).concat(today().slice(0, 4)))].sort();

/* ---- Periode aktif ---- */
function rentang(p) {
  const h = p.acuan, y = h.slice(0, 4), daftar = [];
  let a, b, pa, pb, unit = p.mode;
  if (p.mode === 'hari' || p.mode === 'minggu') {
    a = awalBulan(h); b = akhirBulan(h); pa = awalBulan(h, -1); pb = akhirBulan(pa);
    if (p.mode === 'minggu') { a = senin(a); b = geser(senin(b), 6); pa = senin(pa); pb = geser(a, -1); }
  } else if (p.mode === 'bulan' || p.mode === 'tahun') {
    a = y + '-01-01'; b = y + '-12-31'; pa = (y - 1) + '-01-01'; pb = (y - 1) + '-12-31';
  } else {
    a = p.dari; b = p.sampai; const n = selisih(a, b) + 1; pa = geser(a, -n); pb = geser(a, -1);
    unit = n <= 62 ? 'hari' : 'bulan';
  }
  const t = today(), ujung = b < t ? b : t;
  if (ujung < b) { const x = geser(pa, selisih(a, ujung)); if (x < pb) pb = x; }

  let s = a, e = b;
  if (p.mode === 'tahun') { s = tahunData()[0] + '-01-01'; e = tahunData().slice(-1)[0] + '-12-31'; }
  for (let x = s; x <= e;) {
    let z, l;
    if (unit === 'hari') { z = x; l = `${+x.slice(8)} ${BULAN[+x.slice(5, 7) - 1]}`; }
    else if (unit === 'minggu') { z = geser(x, 6); l = `${+x.slice(8)} ${BULAN[+x.slice(5, 7) - 1]}–${+z.slice(8)} ${BULAN[+z.slice(5, 7) - 1]}`; }
    else if (unit === 'bulan') { z = akhirBulan(x); l = `${BULAN[+x.slice(5, 7) - 1]} ${x.slice(0, 4)}`; }
    else { z = x.slice(0, 4) + '-12-31'; l = x.slice(0, 4); }
    const da = x < s ? s : x, sp = z > e ? e : z;
    daftar.push({ a: da, b: sp, l });
    x = geser(z, 1);
  }
  return { a, b, ujung, pa, pb, daftar };
}

const antara = (arr, a, b) => arr.filter(t => t.tanggal >= a && t.tanggal <= b);
const penjualan = () => {
  const ids = new Set(S.produk.filter(p => !filterKat || p.kategori_id === filterKat).map(p => p.id));
  return TRX.jual.filter(t => ids.has(t.produk_id));
};
const unitDari = l => sum(l, t => t.jumlah);
const omzet = l => sum(l, t => t.jumlah * t.harga_jual);
const persen = (kini, lalu) => !lalu ? (kini ? 'Baru (sebelumnya 0)' : '—') : `${kini >= lalu ? '▲' : '▼'} ${Math.abs((kini - lalu) / lalu * 100).toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`;
const kotak = isi => `<div class="mini">${isi.map(([l, v]) => `<div><span class="muted sm">${l}</span><strong>${v}</strong></div>`).join('')}</div>`;

function kontrol(k, p, r) {
  $('#ctl-' + k).innerHTML = `<div class="ctl" data-k="${k}">
    <select data-f="mode" aria-label="Jenis periode">${Object.entries(MODE).map(([v, n]) => `<option value="${v}"${v === p.mode ? ' selected' : ''}>${n}</option>`).join('')}</select>
    <select data-f="th" aria-label="Pilih tahun">${tahunData().map(y => `<option${y === p.acuan.slice(0, 4) ? ' selected' : ''}>${y}</option>`).join('')}</select>
    ${p.mode === 'custom' ? `<input type="date" data-f="dari" value="${p.dari}" aria-label="Tanggal mulai"><input type="date" data-f="sampai" value="${p.sampai}" aria-label="Tanggal akhir">` : ''}
    <button type="button" class="chip" data-geser="-1">‹ Previous</button><button type="button" class="chip" data-geser="1">Next ›</button></div>
    <p class="muted sm">Periode aktif: <b>${p.mode === 'tahun' ? 'Tahun ' + p.acuan.slice(0, 4) : fmt(r.a) + ' – ' + fmt(r.b)}</b> (WIB)</p>`;
}

/* ---- Grafik SVG (garis atau batang) ---- */
function grafik(el, label, seri, batang) {
  const n = label.length, W = Math.max(640, n * (label[0] && label[0].length > 8 ? 96 : 52) + 80), B = 190;
  const max = Math.max(1, ...seri.flatMap(s => s.d)), lebar = (W - 80) / n;
  const X = i => 70 + lebar * (i + .5), Y = v => B - v / max * 165;
  const teks = v => batang ? rp(v) : v + ' unit';
  let g = '';
  [0, .5, 1].forEach(f => {
    const v = Math.round(max * f);
    g += `<line x1="70" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="#E1E5EB"/><text x="64" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="#5B6675">${v >= 1e6 ? (v / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' jt' : v.toLocaleString('id-ID')}</text>`;
  });
  label.forEach((l, i) => g += `<text x="${X(i)}" y="210" text-anchor="middle" font-size="11" fill="#5B6675">${l}</text>`);
  seri.forEach((s, j) => {
    if (!batang) g += `<polyline fill="none" stroke="${s.c}" stroke-width="2.5" points="${s.d.map((v, i) => X(i) + ',' + Y(v)).join(' ')}"/>`;
    s.d.forEach((v, i) => {
      const tip = esc(`${label[i]} · ${s.n}: ${teks(v)}`), bw = Math.min(18, lebar / 3);
      g += batang ? `<rect x="${X(i) + (j - 1) * bw}" y="${Y(v)}" width="${bw}" height="${B - Y(v)}" fill="${s.c}" data-tip="${tip}"><title>${tip}</title></rect>`
        : `<circle cx="${X(i)}" cy="${Y(v)}" r="4" fill="${s.c}" data-tip="${tip}"><title>${tip}</title></circle>`;
    });
  });
  $(el).innerHTML = `<p class="sm">${seri.map(s => `<span style="color:${s.c}">■</span> ${esc(s.n)}`).join(' &nbsp; ')}</p><div class="gulir"><svg viewBox="0 0 ${W} 220" style="width:100%;min-width:${W}px">${g}</svg></div><p class="tip" aria-live="polite"></p>`;
}

function renderAnalitik() {
  for (const k of ['jual', 'uang']) PER[k] ||= { mode: 'hari', acuan: today(), dari: awalBulan(today()), sampai: today() };
  if (TRX.galat) { $('#chart').innerHTML = $('#chart-uang').innerHTML = `<p class="error">Gagal memuat transaksi: ${esc(TRX.galat)}</p>`; return; }

  // Penjualan
  const p = PER.jual, r = rentang(p), semuaJual = penjualan();
  kontrol('jual', p, r);
  const daftarProduk = S.produk.filter(x => !filterKat || x.kategori_id === filterKat);
  if (!daftarProduk.some(x => x.id === p.produk)) p.produk = (daftarProduk[0] || {}).id;
  const produkDipilih = byId(S.produk, p.produk);
  $('#ctl-jual').insertAdjacentHTML('beforeend', `<label class="field" style="max-width:360px"><span>Produk</span><select id="pilih-produk" aria-label="Pilih produk">${daftarProduk.map(x => `<option value="${x.id}"${x.id === p.produk ? ' selected' : ''}>${esc(x.nama)}</option>`).join('')}</select></label>`);
  const jual = semuaJual.filter(t => t.produk_id === p.produk);
  const kini = antara(jual, r.a, r.ujung), lalu = antara(jual, r.pa, r.pb);
  const hari = Math.max(1, selisih(r.a, r.ujung) + 1);
  $('#ringkas-jual').innerHTML = kotak([['Unit terjual', unitDari(kini)], ['Omzet', rp(omzet(kini))],
    ['Rata-rata per hari', (unitDari(kini) / hari).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' unit'],
    ['Omzet vs periode sebelumnya', persen(omzet(kini), omzet(lalu))]]);
  $('#insight').textContent = kini.length ? `Unit terjual: ${produkDipilih ? produkDipilih.nama : ''}.` : 'Belum ada penjualan produk ini pada periode ini.';
  grafik('#chart', r.daftar.map(x => x.l), [{
    n: produkDipilih ? produkDipilih.nama : 'Produk', c: (WARNA[produkDipilih && produkDipilih.kategori_id] || WARNA[3]).c,
    d: r.daftar.map(x => unitDari(antara(jual, x.a, x.b)))
  }]);

  // Perbandingan cepat (selalu relatif terhadap hari ini) dan per tahun
  const t = today(), y = +t.slice(0, 4), sm = senin(t), bl = awalBulan(t), bp = awalBulan(t, -1);
  const batas = (x, max) => x < max ? x : max;
  const cepat = [
    ['Hari ini vs kemarin', t, geser(t, -1), geser(t, -1)],
    ['Minggu ini vs minggu lalu', sm, geser(sm, -7), geser(t, -7)],
    ['Bulan ini vs bulan lalu', bl, bp, batas(geser(bp, selisih(bl, t)), geser(bl, -1))],
    ['Tahun ini vs tahun lalu', y + '-01-01', (y - 1) + '-01-01', (y - 1) + t.slice(4).replace('02-29', '02-28')]
  ].map(([n, a, pa, pb]) => { const x = omzet(antara(semuaJual, a, t)), z = omzet(antara(semuaJual, pa, pb)); return `<tr><td>${n}</td><td>${rp(x)}</td><td>${rp(z)}</td><td>${persen(x, z)}</td></tr>`; });
  let prev = null;
  const tahunan = tahunData().map(th => {
    const l = semuaJual.filter(x => x.tanggal.startsWith(th)), o = omzet(l);
    const baris = `<tr><td>${th}${+th === y ? ' (berjalan)' : ''}</td><td>${unitDari(l)}</td><td>${rp(o)}</td><td>${prev === null || +th === y ? '—' : persen(o, prev)}</td></tr>`;
    prev = o; return baris;
  });
  $('#banding').innerHTML = `<div class="table-wrap"><table><thead><tr><th>Perbandingan</th><th>Sekarang</th><th>Sebelumnya</th><th>Perubahan</th></tr></thead><tbody>${cepat.join('')}</tbody></table></div>
    <div class="table-wrap"><table><thead><tr><th>Tahun</th><th>Unit</th><th>Omzet</th><th>YoY</th></tr></thead><tbody>${tahunan.join('')}</tbody></table></div>`;

  // Keuangan (seluruh toko)
  const q = PER.uang, u = rentang(q);
  kontrol('uang', q, u);
  const beli = l => sum(l, x => x.jumlah * x.harga_beli);
  const masuk = omzet(antara(TRX.jual, u.a, u.ujung)), keluar = beli(antara(TRX.beli, u.a, u.ujung));
  const beda = masuk - keluar;
  $('#ringkas-uang').innerHTML = kotak([['Total Revenue (pemasukan)', rp(masuk)], ['Pengeluaran: pembelian barang', rp(keluar)],
    ['Selisih', (beda < 0 ? '− ' : '') + rp(Math.abs(beda))], ['Net Profit/Loss', 'Belum lengkap']]) +
    `<p class="hint">${!masuk && !keluar ? 'Belum ada transaksi pada periode ini.' : beda >= 0 ? '<span class="badge b-aman">Surplus arus kas</span>' : '<span class="badge b-restock">Defisit arus kas</span>'} Selisih ini belum berarti untung/rugi: biaya operasional (listrik, sewa, gaji, dll.) belum dicatat.</p>`;
  grafik('#chart-uang', u.daftar.map(x => x.l), [
    { n: 'Pemasukan', c: '#2563EB', d: u.daftar.map(x => omzet(antara(TRX.jual, x.a, x.b))) },
    { n: 'Pembelian barang', c: '#D97706', d: u.daftar.map(x => beli(antara(TRX.beli, x.a, x.b))) }
  ], true);

  // Kartu KPI stok bisa diklik
  $$('#kpis .kpi').forEach((c, i) => { if (i > 1) { c.dataset.stok = i === 2 ? 'perlu_restock' : 'stok_berlebih'; c.tabIndex = 0; c.setAttribute('role', 'button'); } });
}

/* ---- Popup stok: batas sama dengan kartu (14 hari dan 60 hari penjualan) ---- */
let jenisStok = 'perlu_restock';
function isiStok() {
  const kurang = jenisStok === 'perlu_restock';
  const rows = S.status.filter(r => r.status === jenisStok && (!filterKat || r.kategori_id === filterKat));
  $('#stok-judul').textContent = kurang ? 'Produk perlu stok' : 'Produk stok berlebih';
  $('#stok-ket').textContent = kurang ? 'Minimum stok = kebutuhan 14 hari, dari penjualan 30 hari terakhir.' : 'Batas maksimum = kebutuhan 60 hari, dari penjualan 30 hari terakhir.';
  $('#stok-isi').innerHTML = rows.length ? `<table><thead><tr><th>Produk</th><th>Kategori</th><th>Stok</th><th>${kurang ? 'Minimum' : 'Maksimum'}</th><th>${kurang ? 'Kekurangan' : 'Kelebihan'}</th><th>Status</th></tr></thead><tbody>${rows.map(r => {
    const batas = kurang ? Math.ceil(r.terjual_30 * 14 / 30) : r.terjual_30 * 2;
    return `<tr><td>${esc(r.produk)}</td><td>${esc(r.kategori)}</td><td>${r.stok}</td><td>${batas}</td><td>${Math.max(0, kurang ? batas - r.stok : r.stok - batas)}</td><td><span class="badge b-${KELAS[r.status]}">${kurang && !r.stok ? 'Stok habis' : LABEL[r.status]}</span></td></tr>`;
  }).join('')}</tbody></table>` : '<p class="muted">Tidak ada produk pada kondisi ini.</p>';
}
const bukaStok = el => { jenisStok = el.dataset.stok; isiStok(); $('#dlg-stok').showModal(); };

document.addEventListener('click', e => {
  const tip = e.target.closest('[data-tip]');
  if (tip) tip.closest('.gulir').nextElementSibling.textContent = tip.dataset.tip;
  const s = e.target.closest('[data-stok]');
  if (s) bukaStok(s);
  if (e.target.id === 'dlg-stok' || e.target.id === 'stok-tutup') $('#dlg-stok').close();
  const g = e.target.closest('[data-geser]');
  if (g) {
    const p = PER[g.closest('.ctl').dataset.k], n = +g.dataset.geser;
    if (p.mode === 'custom') { const len = (selisih(p.dari, p.sampai) + 1) * n; p.dari = geser(p.dari, len); p.sampai = geser(p.sampai, len); p.acuan = p.dari; }
    else p.acuan = awalBulan(p.acuan, n * (p.mode === 'hari' || p.mode === 'minggu' ? 1 : 12));
    renderAnalitik();
  }
});
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.stok) { e.preventDefault(); bukaStok(e.target); }
});
document.addEventListener('change', e => {
  if (e.target.id === 'pilih-produk') { PER.jual.produk = +e.target.value; renderAnalitik(); return; }
  const c = e.target.closest('.ctl');
  if (!c || !e.target.value) return;
  const p = PER[c.dataset.k], f = e.target.dataset.f, v = e.target.value;
  if (f === 'th') { p.acuan = v + p.acuan.slice(4, 8) + '01'; if (p.mode === 'custom') { p.dari = v + '-01-01'; p.sampai = v + '-12-31'; } }
  else p[f] = v;
  if (p.dari > p.sampai) p[f === 'dari' ? 'sampai' : 'dari'] = v;
  renderAnalitik();
});
// Ambil data terbaru otomatis (perubahan dari perangkat lain)
setInterval(() => { if (!$('#app').hidden && !document.hidden && !$('#dlg').open) refresh(); }, 60000);
