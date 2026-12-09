import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useSessionUser } from '@/hooks/use-session-user';
import { categoryName } from '@/lib/bookmark-categories';

export function useReaderLibrary() {
  const user = useSessionUser();
  const qc = useQueryClient();
  const key = ['reader-library', user?.id];
  const query = useQuery({ queryKey: key, enabled: Boolean(user), queryFn: async () => {
    if (!user) throw new Error('Sign in to view your library.');
    const [categories, bookmarks, progress] = await Promise.all([
      supabase.from('bookmark_categories').select('*').eq('user_id', user.id).order('created_at'),
      readBookmarks(user.id), readProgress(user.id),
    ]);
    if (categories.error) throw categories.error;
    return { categories: categories.data, bookmarks, progress };
  }});
  const refresh = async () => {
    await Promise.all([qc.invalidateQueries({ queryKey: ['reader-library'] }), qc.invalidateQueries({ queryKey: ['my-bookmarks'] }), qc.invalidateQueries({ queryKey: ['profile-reading'] })]);
  };
  const createCategory = async (value: string) => {
    if (!user) throw new Error('Sign in first.');
    const name = categoryName(value, query.data?.categories.map(c => c.name));
    const { data, error } = await supabase.from('bookmark_categories').insert({ user_id: user.id, name }).select().single();
    if (error) throw error;
    await refresh();
    return data.id;
  };
  const saveBookmark = async (novelId: string, categoryId: string | null) => {
    if (!user) throw new Error('Sign in first.');
    const { error } = await supabase.from('bookmarks').upsert({ user_id: user.id, novel_id: novelId, category_id: categoryId }, { onConflict: 'user_id,novel_id' });
    if (error) throw error;
    await refresh();
  };
  const removeBookmark = async (novelId: string) => {
    if (!user) return;
    const { error } = await supabase.from('bookmarks').delete().eq('user_id', user.id).eq('novel_id', novelId);
    if (error) throw error;
    await refresh();
  };
  const renameCategory = async (id: string, value: string) => {
    if (!user) return;
    const previous = query.data?.categories.find(c => c.id === id)?.name;
    const name = categoryName(value, query.data?.categories.map(c => c.name), previous);
    const { error } = await supabase.from('bookmark_categories').update({ name }).eq('user_id', user.id).eq('id', id);
    if (error) throw error;
    await refresh();
  };
  const deleteCategory = async (id: string) => {
    if (!user) return;
    const { error } = await supabase.from('bookmark_categories').delete().eq('user_id', user.id).eq('id', id);
    if (error) throw error;
    await refresh();
  };
  return { ...query, user, createCategory, saveBookmark, removeBookmark, renameCategory, deleteCategory };
}
async function readBookmarks(userId: string) {
  const rows = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase.from('bookmarks').select('id,novel_id,category_id,novels(slug,title,cover_url)').eq('user_id', userId).order('created_at', { ascending: false }).order('id').range(offset, offset + 499);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 500) return rows;
  }
}
async function readProgress(userId: string) {
  const rows = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase.from('reading_progress').select('novel_id,chapter_id,chapter_number,updated_at').eq('user_id', userId).order('novel_id').range(offset, offset + 499);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 500) return rows;
  }
}
