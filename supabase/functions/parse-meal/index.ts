import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface ParsedMealItem {
  name: string;
  portion: string;
  calories: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
}

interface ParsedMealResponse {
  summary_name: string;
  items: ParsedMealItem[];
  total_calories: number;
  total_protein_g: number;
  total_fat_g: number;
  total_carbs_g: number;
  note: string;
}

function buildCorsHeaders(requestOrigin: string | null): Record<string, string> {
  const configuredOrigin = Deno.env.get('ALLOWED_ORIGIN')?.trim();
  const allowOrigin = configuredOrigin || requestOrigin || 'null';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Expose-Headers': 'X-Parse-Provider',
    'Vary': 'Origin',
  };
}

function jsonResponse(
  body: unknown,
  status: number,
  headers: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...headers,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function toSafeNumber(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 10) / 10;
}

function sanitizeParsedMeal(
  raw: Record<string, unknown>,
  fallbackName: string
): ParsedMealResponse {
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  const items: ParsedMealItem[] = rawItems.slice(0, 20).map((entry) => {
    const obj = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    return {
      name: String(obj.name || 'Öğe').slice(0, 60),
      portion: String(obj.portion || '').slice(0, 40),
      calories: Math.round(toSafeNumber(obj.calories)),
      protein_g: toSafeNumber(obj.protein_g),
      fat_g: toSafeNumber(obj.fat_g),
      carbs_g: toSafeNumber(obj.carbs_g),
    };
  });

  const sumKcal = items.reduce((acc, item) => acc + item.calories, 0);
  const sumProtein = items.reduce((acc, item) => acc + item.protein_g, 0);
  const sumFat = items.reduce((acc, item) => acc + item.fat_g, 0);
  const sumCarbs = items.reduce((acc, item) => acc + item.carbs_g, 0);

  return {
    summary_name: String(raw.summary_name || fallbackName).slice(0, 80),
    items,
    total_calories: sumKcal > 0 ? Math.round(sumKcal) : Math.round(toSafeNumber(raw.total_calories)),
    total_protein_g: toSafeNumber(raw.total_protein_g ?? sumProtein),
    total_fat_g: toSafeNumber(raw.total_fat_g ?? sumFat),
    total_carbs_g: toSafeNumber(raw.total_carbs_g ?? sumCarbs),
    note: typeof raw.note === 'string' ? raw.note.slice(0, 200) : '',
  };
}

function extractJsonObject(rawText: string): string {
  const withoutThink = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const withoutFences = withoutThink.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim();
  const start = withoutFences.indexOf('{');
  const end = withoutFences.lastIndexOf('}');
  if (start !== -1 && end > start) {
    return withoutFences.slice(start, end + 1);
  }
  return withoutFences;
}

function extractOpenRouterContent(payload: Record<string, unknown>): string {
  const choices = Array.isArray(payload.choices) ? payload.choices : [];
  const firstChoice = (choices[0] && typeof choices[0] === 'object'
    ? choices[0]
    : {}) as Record<string, unknown>;
  const message = (firstChoice.message && typeof firstChoice.message === 'object'
    ? firstChoice.message
    : {}) as Record<string, unknown>;
  const content = message.content;

  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (part && typeof part === 'object' && typeof (part as Record<string, unknown>).text === 'string') {
          return (part as Record<string, unknown>).text as string;
        }
        return '';
      })
      .join('');
  }
  return '';
}

function parseMealJson(rawText: string, fallbackName: string): ParsedMealResponse | null {
  if (!rawText.trim()) return null;
  const cleaned = extractJsonObject(rawText);
  const parsed = JSON.parse(cleaned) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const sanitized = sanitizeParsedMeal(parsed, fallbackName);
  if (sanitized.total_calories <= 0 && sanitized.items.length === 0) return null;
  return sanitized;
}

async function requestGemini(model: string, apiKey: string, prompt: string): Promise<Response> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  return fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
      },
    }),
    signal: AbortSignal.timeout(12000),
  });
}

async function requestOpenRouter(
  model: string,
  apiKey: string,
  prompt: string,
  requestOrigin: string | null,
  useJsonFormat: boolean
): Promise<Response> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${apiKey}`,
    'X-Title': 'Akvaryum Gunlugu',
  };
  if (requestOrigin && /^https?:\/\//i.test(requestOrigin)) {
    headers['HTTP-Referer'] = requestOrigin;
  }

  const body: Record<string, unknown> = {
    model,
    messages: [
      {
        role: 'system',
        content: 'Yalnızca geçerli JSON döndür. Markdown kod bloğu veya ekstra açıklama ekleme.',
      },
      { role: 'user', content: prompt },
    ],
  };
  if (useJsonFormat) {
    body.response_format = { type: 'json_object' };
  }

  return fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
}

Deno.serve(async (req: Request) => {
  const requestOrigin = req.headers.get('Origin');
  const corsHeaders = buildCorsHeaders(requestOrigin);

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Unauthorized' }, 401, corsHeaders);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !supabaseAnonKey) {
    return jsonResponse({ error: 'Server auth configuration missing' }, 500, corsHeaders);
  }

  const supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  });

  const { data: userData, error: userError } = await supabaseClient.auth.getUser();
  if (userError || !userData?.user) {
    return jsonResponse({ error: 'Invalid or expired session' }, 401, corsHeaders);
  }

  let body: { text?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400, corsHeaders);
  }

  const mealText = typeof body.text === 'string' ? body.text.trim() : '';
  if (!mealText || mealText.length > 500) {
    return jsonResponse(
      { error: 'Please provide a meal description between 1 and 500 characters.' },
      400,
      corsHeaders
    );
  }

  const geminiApiKey = Deno.env.get('GEMINI_API_KEY')?.trim();
  const geminiModel = Deno.env.get('GEMINI_MODEL')?.trim();
  const geminiFallbackModel = Deno.env.get('GEMINI_FALLBACK_MODEL')?.trim();
  const openRouterApiKey = Deno.env.get('OPENROUTER_API_KEY')?.trim();
  const openRouterModelsEnv = Deno.env.get('OPENROUTER_MODEL')?.trim();

  const geminiModelsToTry = [geminiModel, geminiFallbackModel].filter(
    (m, idx, arr): m is string => Boolean(m) && arr.indexOf(m) === idx
  );
  const openRouterModelsToTry = openRouterModelsEnv
    ? openRouterModelsEnv
        .split(',')
        .map((m) => m.trim())
        .filter((m, idx, arr) => Boolean(m) && arr.indexOf(m) === idx)
    : ['openrouter/free'];

  const hasGemini = Boolean(geminiApiKey && geminiModelsToTry.length > 0);
  const hasOpenRouter = Boolean(openRouterApiKey);

  if (!hasGemini && !hasOpenRouter) {
    return jsonResponse({ error: 'No AI provider secrets configured' }, 500, corsHeaders);
  }

  const fallbackName = mealText.slice(0, 60);
  const prompt = [
    'Sen sakin ve gerçekçi bir Türk beslenme yardımcısısın.',
    'Aşağıdaki Türkçe öğün metnini ayrıştır ve makul porsiyon varsayımlarıyla kalori ile makro besin değerlerini tahmin et.',
    'Varsayılan porsiyonlarda Türkiye ev ölçülerini baz al (abartılı tepeleme yerine silme/orta kaşık):',
    'Belirtilmedikçe yaklaşık 1 yemek kaşığı yoğurt = 25 g, 1 yemek kaşığı yulaf = 10 g, 1 yemek kaşığı tahin = 12 g gibi gerçekçi değerler kullan.',
    'Her kalemin portion alanına yaklaşık gramını mutlaka yaz (ör. "1 yemek kaşığı (~12 g)").',
    'Bileşik yemekleri ve kullanılan yağ/sosları tek kalemde birleştirmek yerine ayrı ayrı items satırlarına böl (ör. "yarım muz" ayrı kalem; "zeytinyağlı soğan ve havuç sote" ise "Soğan", "Havuç", "Zeytinyağı" olarak ayrı kalemler halinde kendi calories, protein_g, fat_g ve carbs_g değerleriyle dönsün).',
    'Yanıtı yalnızca geçerli JSON olarak döndür.',
    'Beklenen JSON şeması:',
    '{',
    '  "summary_name": "Kısa Türkçe öğün başlığı",',
    '  "items": [',
    '    { "name": "Besin adı", "portion": "Tahmini porsiyon", "calories": 0, "protein_g": 0, "fat_g": 0, "carbs_g": 0 }',
    '  ],',
    '  "total_calories": 0,',
    '  "total_protein_g": 0,',
    '  "total_fat_g": 0,',
    '  "total_carbs_g": 0,',
    '  "note": "Kısa ve yargısız Türkçe porsiyon notu"',
    '}',
    `Öğün metni: """${mealText}"""`,
  ].join('\n');

  let lastStatus = 502;
  let sawTransientGeminiError = false;

  // 1) Try Gemini models first
  if (hasGemini && geminiApiKey) {
    for (const model of geminiModelsToTry) {
      const maxAttempts = geminiModelsToTry.length === 1 && !hasOpenRouter ? 2 : 1;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          const res = await requestGemini(model, geminiApiKey, prompt);
          if (res.ok) {
            const payload = await res.json();
            const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
            const sanitized = typeof rawText === 'string' ? parseMealJson(rawText, fallbackName) : null;
            if (!sanitized) {
              console.error(`Empty/invalid Gemini payload (${model}):`, JSON.stringify(payload).slice(0, 500));
              return jsonResponse({ error: 'Empty estimation response' }, 502, corsHeaders);
            }
            console.log(`parse-meal served by gemini:${model}`);
            return jsonResponse(sanitized, 200, {
              ...corsHeaders,
              'X-Parse-Provider': `gemini:${model}`,
            });
          }

          lastStatus = res.status;
          const errBody = await res.text();
          console.error(`Gemini API error (${model}, attempt ${attempt}):`, res.status, errBody);

          const isTransient = res.status === 503 || res.status === 429;
          if (!isTransient) {
            return jsonResponse({ error: 'Nutrition estimation service error' }, 502, corsHeaders);
          }
          sawTransientGeminiError = true;
          if (attempt < maxAttempts) {
            await new Promise((resolve) => setTimeout(resolve, 700));
            continue;
          }
          break;
        } catch (err) {
          console.error(`Gemini request error (${model}, attempt ${attempt}):`, err);
          return jsonResponse({ error: 'Failed to parse meal nutrition' }, 502, corsHeaders);
        }
      }
    }
  }

  // 2) Fallback to OpenRouter only on Gemini 503/429 (or if Gemini is not configured)
  if (hasOpenRouter && openRouterApiKey && (!hasGemini || sawTransientGeminiError)) {
    for (const model of openRouterModelsToTry) {
      try {
        let res = await requestOpenRouter(model, openRouterApiKey, prompt, requestOrigin, true);

        if (!res.ok && res.status === 400) {
          const errBody = await res.text();
          if (/response_format|json_object|structured|not support|invalid param/i.test(errBody)) {
            console.error(`OpenRouter (${model}) rejected response_format; retrying without it:`, errBody.slice(0, 300));
            res = await requestOpenRouter(model, openRouterApiKey, prompt, requestOrigin, false);
          } else {
            lastStatus = 400;
            console.error(`OpenRouter API error (${model}):`, 400, errBody);
            continue;
          }
        }

        if (!res.ok) {
          lastStatus = res.status;
          const errBody = await res.text();
          console.error(`OpenRouter API error (${model}):`, res.status, errBody);
          continue;
        }

        const payload = (await res.json()) as Record<string, unknown>;
        const rawText = extractOpenRouterContent(payload);
        const sanitized = parseMealJson(rawText, fallbackName);
        if (!sanitized) {
          console.error(`OpenRouter (${model}) returned invalid/empty meal JSON:`, rawText.slice(0, 400));
          lastStatus = 502;
          continue;
        }

        console.log(`parse-meal served by openrouter:${model}`);
        return jsonResponse(sanitized, 200, {
          ...corsHeaders,
          'X-Parse-Provider': `openrouter:${model}`,
        });
      } catch (err) {
        console.error(`OpenRouter request error (${model}):`, err);
        lastStatus = 502;
        continue;
      }
    }
  }

  const outStatus = lastStatus === 503 || lastStatus === 429 ? lastStatus : 502;
  return jsonResponse({ error: 'Nutrition estimation service error' }, outStatus, corsHeaders);
});