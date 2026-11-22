// config.js – koneksi ke Supabase
const SUPABASE_URL = 'https://ogfijdqiaokepssibmgb.supabase.co';   // contoh: https://abcdxyz.supabase.co
const SUPABASE_KEY = 'sb_publishable_BGm74D8a7Sm2ithEvPtZag_Shk6lmTH';    // diawali sb_publishable_...

const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);