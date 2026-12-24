/**
 * Natural-language meal parsing client.
 * STRICT SECURITY RULE: Calls ONLY the Supabase Edge Function `parse-meal`.
 * NEVER places Gemini API keys or direct Gemini calls in frontend code.
 */

import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient.js';

export async function parseMealWithAI(text) {
  const cleanText = (text || '').trim();
  if (!cleanText) {
    return {
      ok: false,
      reason: 'empty',
      messageTr: 'Önce kısaca ne yediğini yazabilir misin?',
    };
  }

  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      reason: 'demo_mode',
      messageTr:
        'Yazarak hesaplama (AI), Supabase bağlantısı ve parse-meal Edge Function kurulduğunda aktif olur. Demo modunda "Manuel" sekmesinden kolayca öğün ekleyebilirsin.',
    };
  }

  try {
    const client = await getSupabaseClient();
    const { data, error } = await client.functions.invoke('parse-meal', {
      body: { text: cleanText },
    });

    if (error) {
      return {
        ok: false,
        reason: 'function_error',
        messageTr:
          'parse-meal Edge Function şu an ulaşılamıyor veya henüz dağıtılmamış. İstersen öğününü Manuel sekmesinden ekleyebilirsin.',
      };
    }

    if (!data || typeof data !== 'object' || !Number.isFinite(Number(data.total_calories))) {
      return {
        ok: false,
        reason: 'invalid_response',
        messageTr:
          'Öğün tahmini beklenmedik bir yanıt döndürdü. Manuel girişle devam edebilirsin.',
      };
    }

    return {
      ok: true,
      data: {
        summary_name: String(data.summary_name || cleanText).slice(0, 80),
        items: Array.isArray(data.items) ? data.items : [],
        total_calories: Math.max(0, Math.round(Number(data.total_calories) || 0)),
        total_protein_g: Math.max(0, Math.round((Number(data.total_protein_g) || 0) * 10) / 10),
        total_fat_g: Math.max(0, Math.round((Number(data.total_fat_g) || 0) * 10) / 10),
        total_carbs_g: Math.max(0, Math.round((Number(data.total_carbs_g) || 0) * 10) / 10),
        note: typeof data.note === 'string' ? data.note : '',
      },
    };
  } catch {
    return {
      ok: false,
      reason: 'network_error',
      messageTr:
        'Bağlantı kurulamadı. parse-meal Edge Function dağıtımını kontrol edebilir veya Manuel sekmesinden kayıt ekleyebilirsin.',
    };
  }
}
