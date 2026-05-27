import { useState, useEffect } from 'react';
import { supabase, USE_SUPABASE } from '../lib/supabase';

export function useSupabaseAuth() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState(null);

  useEffect(() => {
    if (!USE_SUPABASE) {
      setLoading(false);
      return;
    }

    supabase.auth.getSession().then(({ data: { session: s } }) => {
      setSession(s);
      setUser(s?.user ?? null);
      setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      setUser(s?.user ?? null);
    });

    return () => subscription.unsubscribe();
  }, []);

  const signIn = async (email, password) => {
    if (!USE_SUPABASE) return { error: { message: 'Supabase not enabled' } };
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    return { data, error };
  };

  const signUp = async (email, password, metadata = {}) => {
    if (!USE_SUPABASE) return { error: { message: 'Supabase not enabled' } };
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: metadata },
    });
    return { data, error };
  };

  const signOut = async () => {
    if (!USE_SUPABASE) return;
    await supabase.auth.signOut();
  };

  const updatePassword = async (newPassword) => {
    if (!USE_SUPABASE) return { error: { message: 'Supabase not enabled' } };
    const { data, error } = await supabase.auth.updateUser({ password: newPassword });
    return { data, error };
  };

  return {
    session,
    user,
    loading,
    signIn,
    signUp,
    signOut,
    updatePassword,
    isSupabaseEnabled: USE_SUPABASE,
  };
}
