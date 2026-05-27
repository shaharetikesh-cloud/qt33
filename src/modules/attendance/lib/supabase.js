import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_ATTENDANCE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_ATTENDANCE_SUPABASE_ANON_KEY || '';
const enableFlag = import.meta.env.VITE_ATTENDANCE_USE_SUPABASE;

export const USE_SUPABASE = enableFlag === 'true' && Boolean(supabaseUrl) && Boolean(supabaseAnonKey);

export const supabase = USE_SUPABASE
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

export const isSupabaseConfigured = Boolean(supabaseUrl) && Boolean(supabaseAnonKey);
