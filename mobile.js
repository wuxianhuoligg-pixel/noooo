// 手机独立版：没有服务端。数据存在手机本地，接口调用在这里就地拦截。
// app.js 完全不知道后端已经不在了——它继续 fetch('/api/...')，由下面接管。

const realFetch = window.fetch.bind(window);

// ---------------- 本地数据库（IndexedDB） ----------------
const DB_NAME = 'novel-studio';
let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function dbPut(project) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('projects', 'readwrite');
    tx.objectStore('projects').put(project);
    tx.oncomplete = () => resolve(project);
    tx.onerror = () => reject(tx.error);
  });
}

async function dbGet(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('projects', 'readonly');
    const req = tx.objectStore('projects').get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function dbAll() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('projects', 'readonly');
    const req = tx.objectStore('projects').getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function dbDel(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('projects', 'readwrite');
    tx.objectStore('projects').delete(id);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

// ---------------- 密钥 ----------------
const KEY_STORAGE = 'novel.deepseek.key';

function getKey() {
  return (localStorage.getItem(KEY_STORAGE) || '').trim();
}

function isMock() {
  return !getKey() && localStorage.getItem('novel.mock') === '1';
}

function askForKey() {
  const value = prompt(
    '粘贴 DeepSeek API 密钥（sk- 开头）。\n\n密钥只存在这台手机的浏览器里，不会发到别处。\n留空并确定 = 模拟模式（不花钱，但不生成真内容）。',
    getKey()
  );
  if (value === null) return;
  const trimmed = value.trim();
  if (trimmed) {
    localStorage.setItem(KEY_STORAGE, trimmed);
    localStorage.removeItem('novel.mock');
  } else {
    localStorage.removeItem(KEY_STORAGE);
    localStorage.setItem('novel.mock', '1');
  }
  location.reload();
}

// ---------------- 工具 ----------------
function newId(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function parseJson(text) {
  if (!text) throw new Error('模型没有返回内容');
  let body = String(text).trim();
  const fence = body.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) body = fence[1].trim();
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('返回内容里找不到 JSON');
  return JSON.parse(body.slice(start, end + 1));
}

function sampleText(text, maxChars) {
  const max = maxChars || 12000;
  const t = String(text || '').replace(/\r\n/g, '\n').trim();
  if (t.length <= max) return t;
  const head = Math.floor(max * 0.4);
  const tail = Math.floor(max * 0.12);
  const middle = max - head - tail;
  const segments = 4;
  const segLen = Math.floor(middle / segments);
  const midStart = head;
  const midEnd = t.length - tail;
  let out = t.slice(0, head);
  for (let i = 0; i < segments; i++) {
    const start = Math.floor(midStart + ((midEnd - midStart) * i) / segments);
    out += '\n\n……（中段节选 ' + (i + 1) + '）……\n\n' + t.slice(start, start + segLen);
  }
  out += '\n\n……（结尾节选）……\n\n' + t.slice(t.length - tail);
  return out;
}

// ---------------- 调模型 ----------------
async function chat(opts) {
  const messages = opts.messages;
  const json = Boolean(opts.json);
  const temperature = opts.temperature == null ? 1.1 : opts.temperature;
  const maxTokens = opts.maxTokens || 6000;

  if (isMock()) return { content: mockReply(json), usage: null };

  const key = getKey();
  if (!key) {
    const err = new Error('还没有配置 API 密钥');
    err.code = 'NO_KEY';
    throw err;
  }
  const payload = { model: 'deepseek-flash', messages, temperature, max_tokens: maxTokens, stream: false };
  if (json) payload.response_format = { type: 'json_object' };

  const res = await realFetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  if (!res.ok) {
    let hint = text.slice(0, 200);
    try {
      const parsed = JSON.parse(text);
      if (parsed.error && parsed.error.message) hint = parsed.error.message;
    } catch (e) {}
    throw new Error('模型接口 ' + res.status + '：' + hint);
  }
  const data = JSON.parse(text);
  const choice = data.choices && data.choices[0];
  return { content: (choice && choice.message && choice.message.content) || '', usage: data.usage || null };
}

function mockReply(json) {
  if (!json) {
    return '（模拟模式生成的占位正文，只用来验证流程。）\n\n' + '他推开门，屋里的味道先扑了上来。'.repeat(30);
  }
  return JSON.stringify({
    books: [{ summary: '模拟摘要', world: '模拟世界观', goldenFinger: '模拟金手指', protagonist: '模拟主角', conflict: '模拟冲突', pacing: '模拟节奏', style: '模拟文风' }],
    passages: [{ bookIndex: 0, quote: '模拟精彩段落', why: '模拟理由' }],
    twists: [{ bookIndex: 0, description: '模拟转折', mechanism: '模拟机制' }],
    rhythm: { hookFrequency: '模拟钩子频率', climaxPattern: '模拟高潮模式', chapterPattern: '模拟单章结构' },
    sharedEssence: ['模拟共性精华'],
    characters: [
      { name: '模拟角色甲', role: '主角', age: '20', appearance: '模拟外貌', personality: '模拟性格', want: '模拟欲望', wound: '模拟创伤', secret: '模拟秘密', arc: '模拟弧光', relations: '模拟关系' },
      { name: '模拟角色乙', role: '对手', age: '30', appearance: '模拟外貌', personality: '模拟性格', want: '模拟欲望', wound: '模拟创伤', secret: '模拟秘密', arc: '模拟弧光', relations: '模拟关系' },
    ],
    chapters: [1, 2, 3, 4, 5, 6].map(function (i) {
      return { index: i, title: '模拟第' + i + '章', goal: '模拟本章目标' };
    }),
    logline: '模拟一句话故事',
    theme: '模拟主题',
  });
}

// ---------------- 提示词 ----------------
function analyzePrompt(project, sampleChars) {
  const books = project.sources
    .map(function (s, i) {
      return '【第 ' + (i + 1) + ' 本】《' + (s.title || '未命名') + '》\n' + sampleText(s.text, sampleChars);
    })
    .join('\n\n====================\n\n');

  return [
    { role: 'system', content: '你是资深中文网文编辑，擅长把商业小说拆成可复用的骨架。你只提取结构和手法，不搬运原文。所有输出必须是合法 JSON。' },
    {
      role: 'user',
      content:
        '下面是 ' + project.sources.length + ' 本书的节选。请逐本拆解，然后归纳共性。\n\n' + books + '\n\n' +
        '严格按这个 JSON 结构输出：\n' +
        '{\n' +
        '  "books": [{"summary":"60字内","world":"60字内","goldenFinger":"30字内","protagonist":"40字内","conflict":"40字内","pacing":"40字内","style":"30字内"}],\n' +
        '  "passages": [{"bookIndex":0,"quote":"摘一句不超过80字、真实出现的原句","why":"30字内"}],\n' +
        '  "twists": [{"bookIndex":0,"description":"一个具体转折，40字内","mechanism":"为什么有效，30字内"}],\n' +
        '  "rhythm": {"hookFrequency":"钩子多久出现一次","climaxPattern":"高潮怎么堆起来","chapterPattern":"单章结构"},\n' +
        '  "sharedEssence": ["共性精华，4-8条"]\n' +
        '}\n' +
        '要求：passages 每本 2-3 条，quote 必须真实出现在节选里；twists 每本 2-3 条；全部中文。',
    },
  ];
}

function characterPrompt(project) {
  const material =
    (project.extracts || [])
      .filter(function (e) { return e.adopted; })
      .map(function (e) { return '- [' + e.type + '] ' + e.title + '：' + e.content; })
      .join('\n') || '（暂未选用素材）';

  return [
    { role: 'system', content: '你是擅长人物设计的网文编辑。人物必须有明确的欲望、阻力和秘密。所有输出是合法 JSON。' },
    {
      role: 'user',
      content:
        '【作者的一句话故事】' + (project.settings.premise || '（未定，请自己提出一个）') + '\n\n' +
        '【已选用的骨架素材】\n' + material + '\n\n' +
        '设计 5-7 个能撑起这本书的人物，严格按 JSON 输出：\n' +
        '{"characters":[{"name":"名字","role":"主角/对手/盟友/导师/反派","age":"年龄段","appearance":"外貌一句话","personality":"30字内","want":"最想要什么","wound":"创伤或恐惧","secret":"不愿被人知道的秘密","arc":"这本书里怎么变","relations":"与他人的关系"}]}\n' +
        '要求：主角和主要对手的 want 必须互相冲突；不要"善良勇敢"这种标签。',
    },
  ];
}

function outlinePrompt(project) {
  const s = project.settings;
  const material =
    (project.extracts || [])
      .filter(function (e) { return e.adopted; })
      .map(function (e) { return '- [' + e.type + '] ' + e.title + '：' + e.content; })
      .join('\n') || '（暂无）';
  const characters =
    (project.characters || [])
      .filter(function (c) { return c.adopted; })
      .map(function (c) { return '- ' + c.name + '（' + c.role + '）：欲望=' + c.want + '；恐惧=' + c.wound + '；秘密=' + c.secret; })
      .join('\n') || '（暂无）';

  return [
    { role: 'system', content: '你是擅长结构的中文网文编辑。每章都要有明确目标、阻力和钩子。所有输出是合法 JSON。' },
    {
      role: 'user',
      content:
        '【一句话故事】' + (s.premise || '（未定）') + '\n' +
        '【主线走势】' + (s.direction || '（未定）') + '\n' +
        '【节奏要求】' + (s.pacing || '（未定）') + '\n' +
        '【文风】' + (s.tone || '（未定）') + '\n' +
        '【目标章数】' + s.targetChapters + ' 章\n' +
        '【每章字数】约 ' + s.wordsPerChapter + ' 字\n' +
        '【必须避免】' + (s.constraints || '（无）') + '\n\n' +
        '【可用骨架素材】\n' + material + '\n\n' +
        '【已确认人物】\n' + characters + '\n\n' +
        '严格按 JSON 输出：\n' +
        '{"logline":"一句话故事，40字内","theme":"主题，20字内","chapters":[{"index":1,"title":"章节标题","goal":"谁要做什么、遇到什么阻力、结尾留什么钩子（60字内）"}]}\n' +
        '要求：chapters 数量必须正好等于 ' + s.targetChapters + ' 章；每章必须写清阻力和钩子。',
    },
  ];
}

function chapterPrompt(project, chapter) {
  const s = project.settings;
  const prevBlocks =
    (project.chapters || [])
      .filter(function (c) { return c.index < chapter.index && c.content; })
      .slice(-2)
      .map(function (c) { return '【第 ' + c.index + ' 章 · ' + c.title + '】\n' + (c.content || '').slice(-1200); })
      .join('\n\n');
  const characters =
    (project.characters || [])
      .filter(function (c) { return c.adopted; })
      .map(function (c) { return '- ' + c.name + '（' + c.role + '）：欲望=' + c.want + '；恐惧=' + c.wound + '；秘密=' + c.secret; })
      .join('\n') || '（暂无）';
  const near =
    (project.chapters || [])
      .filter(function (c) { return Math.abs(c.index - chapter.index) <= 2; })
      .map(function (c) { return '第 ' + c.index + ' 章《' + c.title + '》：' + c.goal; })
      .join('\n');

  return [
    { role: 'system', content: '你是中文网络小说作者。你写正文，不写提纲、不写解释。语言具体、有画面，不用成语堆砌。' },
    {
      role: 'user',
      content:
        '【全书设定】\n一句话故事：' + (s.premise || '') + '\n文风：' + (s.tone || '朴素、具体、少形容词') + '\n必须避免：' + (s.constraints || '无') + '\n\n' +
        '【人物】\n' + characters + '\n\n' +
        '【前后章节】\n' + near + '\n\n' +
        '【前情正文】\n' + (prevBlocks || '（这是第一章，没有前情）') + '\n\n' +
        '【本章任务】第 ' + chapter.index + ' 章《' + chapter.title + '》\n' + chapter.goal + '\n\n' +
        '【长度】约 ' + s.wordsPerChapter + ' 字。\n\n' +
        '直接写正文：开头三句内必须有动作或异常；对白要短；结尾留钩子。只输出正文，不要标题，不要解释。',
    },
  ];
}

// ---------------- 业务动作 ----------------
function emptyProject(title) {
  return {
    id: newId('bk'),
    title: title || '未命名作品',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    sources: [],
    analysis: null,
    extracts: [],
    characters: [],
    settings: {
      premise: '',
      direction: '',
      pacing: '',
      tone: '',
      constraints: '',
      targetChapters: 20,
      wordsPerChapter: 2500,
      autoContinue: false,
      model: 'deepseek-flash',
    },
    chapters: [],
  };
}

async function save(project) {
  project.updatedAt = new Date().toISOString();
  await dbPut(project);
  return project;
}

async function need(id) {
  const project = await dbGet(id);
  if (!project) throw Object.assign(new Error('项目不存在'), { status: 404 });
  return project;
}

async function doAnalyze(project, sampleChars) {
  if (!project.sources.length) throw Object.assign(new Error('先添加至少一本书'), { status: 400 });
  const result = await chat({ messages: analyzePrompt(project, sampleChars), temperature: 0.6, json: true });
  const data = parseJson(result.content);

  const extracts = [];
  function push(type, title, text, sourceIndex) {
    if (!text) return;
    extracts.push({
      id: newId('ex'),
      type: type,
      title: String(title).slice(0, 200),
      content: String(text).slice(0, 800),
      sourceIndex: sourceIndex == null ? null : sourceIndex,
      adopted: false,
    });
  }
  (data.books || []).forEach(function (b, i) {
    const name = project.sources[i] ? project.sources[i].title : '第 ' + (i + 1) + ' 本';
    push('world', name + ' · 世界观', b.world, i);
    push('goldenFinger', name + ' · 金手指', b.goldenFinger, i);
    push('conflict', name + ' · 冲突模式', b.conflict, i);
    push('pacing', name + ' · 节奏', b.pacing, i);
    push('style', name + ' · 文风', b.style, i);
  });
  (data.passages || []).forEach(function (p) { push('passage', String(p.quote || '').slice(0, 60), p.why, p.bookIndex); });
  (data.twists || []).forEach(function (t) { push('twist', t.description, t.mechanism, t.bookIndex); });
  (data.sharedEssence || []).forEach(function (e) { push('essence', '共性精华', e); });

  const kept = new Set(
    (project.extracts || [])
      .filter(function (e) { return e.adopted; })
      .map(function (e) { return e.type + '|' + e.title; })
  );
  extracts.forEach(function (item) {
    if (kept.has(item.type + '|' + item.title)) item.adopted = true;
  });

  project.analysis = {
    books: data.books || [],
    rhythm: data.rhythm || null,
    sharedEssence: data.sharedEssence || [],
    analyzedAt: new Date().toISOString(),
  };
  project.extracts = extracts;
  return save(project);
}

async function doSuggestCharacters(project) {
  const result = await chat({ messages: characterPrompt(project), temperature: 1.0, json: true });
  const data = parseJson(result.content);
  const added = (data.characters || []).map(function (c) {
    return {
      id: newId('ch'),
      name: c.name || '未命名',
      role: c.role || '',
      age: c.age || '',
      appearance: c.appearance || '',
      personality: c.personality || '',
      want: c.want || '',
      wound: c.wound || '',
      secret: c.secret || '',
      arc: c.arc || '',
      relations: c.relations || '',
      adopted: false,
      origin: 'ai',
    };
  });
  project.characters = (project.characters || []).concat(added);
  return save(project);
}

async function doSuggestOutline(project) {
  const target = Number(project.settings.targetChapters) || 20;
  const result = await chat({ messages: outlinePrompt(project), temperature: 0.9, maxTokens: 8000, json: true });
  const data = parseJson(result.content);
  const existing = new Map((project.chapters || []).map(function (c) { return [c.index, c]; }));
  project.chapters = (data.chapters || []).slice(0, target).map(function (c, i) {
    const index = i + 1;
    const old = existing.get(index);
    return {
      index: index,
      title: c.title || '第 ' + index + ' 章',
      goal: c.goal || '',
      content: old ? old.content : '',
      status: old && old.content ? 'done' : 'empty',
      words: old && old.content ? old.content.length : 0,
    };
  });
  project.outlineMeta = { logline: data.logline || '', theme: data.theme || '', generatedAt: new Date().toISOString() };
  return save(project);
}

async function doGenerateChapter(project, index) {
  const chapter = project.chapters.find(function (c) { return c.index === Number(index); });
  if (!chapter) throw Object.assign(new Error('章节不存在'), { status: 404 });
  const result = await chat({ messages: chapterPrompt(project, chapter), temperature: 1.15, maxTokens: 8000 });
  const text = String(result.content || '').trim();
  if (!text) throw new Error('模型没有返回正文');
  chapter.content = text;
  chapter.status = 'done';
  chapter.words = text.length;
  chapter.generatedAt = new Date().toISOString();
  return save(project);
}

function exportText(project) {
  const lines = ['# ' + project.title, ''];
  if (project.outlineMeta && project.outlineMeta.logline) lines.push('> ' + project.outlineMeta.logline, '');
  const written = (project.chapters || []).filter(function (c) { return c.content; });
  const total = written.reduce(function (sum, c) { return sum + (c.words || 0); }, 0);
  lines.push('共 ' + written.length + ' 章，约 ' + total + ' 字。', '');
  written.forEach(function (c) {
    lines.push('## 第 ' + c.index + ' 章 ' + c.title, '', c.content, '');
  });
  return lines.join('\n');
}

// ---------------- 本地接口路由 ----------------
async function routeApi(pathname, method, body) {
  const parts = pathname.split('/').filter(Boolean);

  if (parts[1] === 'health') {
    return { status: 200, body: { ok: true, hasKey: Boolean(getKey()), mock: isMock() } };
  }

  if (parts[1] === 'projects' && parts.length === 2) {
    if (method === 'GET') {
      const all = await dbAll();
      const projects = all
        .map(function (p) {
          return {
            id: p.id,
            title: p.title,
            updatedAt: p.updatedAt,
            chapters: (p.chapters || []).length,
            target: p.settings.targetChapters,
            sources: (p.sources || []).length,
          };
        })
        .sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); });
      return { status: 200, body: { projects: projects } };
    }
    if (method === 'POST') {
      const project = emptyProject(body.title);
      await save(project);
      return { status: 201, body: { project: project } };
    }
  }

  if (parts[1] === 'projects' && parts[2]) {
    const id = parts[2];
    const action = parts[3];

    if (method === 'GET' && !action) return { status: 200, body: { project: await need(id) } };
    if (method === 'DELETE' && !action) {
      await need(id);
      await dbDel(id);
      return { status: 200, body: { ok: true } };
    }
    if (method === 'PATCH' && !action) {
      const project = await need(id);
      if (body.title != null) project.title = String(body.title).slice(0, 120);
      if (body.settings) project.settings = Object.assign({}, project.settings, body.settings);
      return { status: 200, body: { project: await save(project) } };
    }
    if (action === 'sources' && method === 'POST') {
      const project = await need(id);
      const text = String(body.text || '').trim();
      if (!text) throw Object.assign(new Error('文本是空的'), { status: 400 });
      project.sources.push({
        id: newId('src'),
        title: String(body.title || '未命名书 ' + (project.sources.length + 1)).slice(0, 120),
        text: text,
        chars: text.length,
        addedAt: new Date().toISOString(),
      });
      return { status: 200, body: { project: await save(project) } };
    }
    if (action === 'sources' && parts[4] && method === 'DELETE') {
      const project = await need(id);
      project.sources = project.sources.filter(function (s) { return s.id !== parts[4]; });
      return { status: 200, body: { project: await save(project) } };
    }
    if (action === 'analyze' && method === 'POST') {
      return { status: 200, body: { project: await doAnalyze(await need(id), body.sampleChars) } };
    }
    if (action === 'extracts' && parts[4] && method === 'PATCH') {
      const project = await need(id);
      const item = project.extracts.find(function (e) { return e.id === parts[4]; });
      if (!item) throw Object.assign(new Error('素材不存在'), { status: 404 });
      if (body.adopted != null) item.adopted = Boolean(body.adopted);
      if (body.content != null) item.content = String(body.content).slice(0, 2000);
      return { status: 200, body: { project: await save(project) } };
    }
    if (action === 'characters') {
      const project = await need(id);
      if (!parts[4] && method === 'POST') {
        if (body.suggest) return { status: 200, body: { project: await doSuggestCharacters(project) } };
        project.characters.push({
          id: newId('ch'),
          name: body.name || '新角色',
          role: body.role || '',
          age: '',
          appearance: '',
          personality: '',
          want: '',
          wound: '',
          secret: '',
          arc: '',
          relations: '',
          adopted: true,
          origin: 'user',
        });
        return { status: 200, body: { project: await save(project) } };
      }
      if (parts[4] && method === 'PATCH') {
        const item = project.characters.find(function (c) { return c.id === parts[4]; });
        if (!item) throw Object.assign(new Error('角色不存在'), { status: 404 });
        ['name', 'role', 'age', 'appearance', 'personality', 'want', 'wound', 'secret', 'arc', 'relations'].forEach(function (key) {
          if (body[key] != null) item[key] = String(body[key]);
        });
        if (body.adopted != null) item.adopted = Boolean(body.adopted);
        return { status: 200, body: { project: await save(project) } };
      }
      if (parts[4] && method === 'DELETE') {
        project.characters = project.characters.filter(function (c) { return c.id !== parts[4]; });
        return { status: 200, body: { project: await save(project) } };
      }
    }
    if (action === 'outline' && method === 'POST') {
      return { status: 200, body: { project: await doSuggestOutline(await need(id)) } };
    }
    if (action === 'chapters' && parts[4]) {
      const project = await need(id);
      const chapter = project.chapters.find(function (c) { return c.index === Number(parts[4]); });
      if (!chapter) throw Object.assign(new Error('章节不存在'), { status: 404 });
      if (method === 'PATCH') {
        if (body.title != null) chapter.title = String(body.title).slice(0, 200);
        if (body.goal != null) chapter.goal = String(body.goal).slice(0, 1000);
        if (body.content != null) {
          chapter.content = String(body.content);
          chapter.words = chapter.content.length;
          chapter.status = chapter.content.trim() ? 'done' : 'empty';
        }
        return { status: 200, body: { project: await save(project) } };
      }
      if (method === 'POST' && parts[5] === 'generate') {
        return { status: 200, body: { project: await doGenerateChapter(project, parts[4]) } };
      }
    }
  }

  throw Object.assign(new Error('接口不存在'), { status: 404 });
}

// 拦截 app.js 的 fetch
window.fetch = async function (input, init) {
  const url = typeof input === 'string' ? input : input.url;
  if (url.indexOf('/api/') !== 0) return realFetch(input, init);
  const method = (init && init.method) || 'GET';
  let body = {};
  if (init && init.body) {
    try {
      body = JSON.parse(init.body);
    } catch (e) {
      body = {};
    }
  }
  try {
    const result = await routeApi(new URL(url, location.href).pathname, method, body);
    return new Response(JSON.stringify(result.body), { status: result.status, headers: { 'Content-Type': 'application/json' } });
  } catch (err) {
    const status = err.status || (err.code === 'NO_KEY' ? 401 : 500);
    return new Response(JSON.stringify({ error: err.message, code: err.code || null }), {
      status: status,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};

// 导出：app.js 用的是 <a href="/api/.../export" download>，接管成直接下载
document.addEventListener(
  'click',
  function (e) {
    const link = e.target.closest('a[href^="/api/"][download]');
    if (!link) return;
    e.preventDefault();
    const match = link.getAttribute('href').match(/\/api\/projects\/([^/]+)\/export/);
    if (!match) return;
    dbGet(match[1]).then(function (project) {
      if (!project) return;
      const blob = new Blob([exportText(project)], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = project.title + '.md';
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    });
  },
  true
);

// 点侧栏底部状态条 = 重新设置密钥
document.addEventListener('click', function (e) {
  if (e.target.closest('#status')) askForKey();
});

// 首次打开没有密钥：问一次
window.addEventListener('load', function () {
  if (!getKey() && localStorage.getItem('novel.mock') !== '1') {
    setTimeout(askForKey, 500);
  }
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('./sw.js').catch(function () {});
  });
}
