// 小说工坊前端
const state = {
  projects: [],
  project: null,
  tab: 'sources',
  openChapter: null,
  autoWriting: false,
  autoStop: false,
  hasKey: true,
  mock: false,
};

const TABS = [
  ['sources', '① 素材'],
  ['extracts', '② 提炼'],
  ['characters', '③ 角色'],
  ['outline', '④ 大纲'],
  ['writing', '⑤ 写作'],
  ['export', '⑥ 导出'],
];

const TYPE_LABEL = {
  world: '世界观',
  goldenFinger: '金手指',
  conflict: '冲突模式',
  pacing: '节奏',
  style: '文风',
  passage: '精彩段落',
  twist: '转折',
  essence: '共性精华',
};

const $ = (sel) => document.querySelector(sel);
const content = $('#content');

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toast(message, isError) {
  const el = $('#toast');
  el.textContent = message;
  el.className = 'show' + (isError ? ' err' : '');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => {
    el.className = '';
  }, isError ? 6000 : 2600);
}

function busy(on, text, stoppable) {
  const el = $('#busy');
  el.classList.toggle('show', on);
  $('#busy-text').textContent = text || '处理中…';
  const old = document.getElementById('stop-auto');
  if (old) old.remove();
  if (on && stoppable) {
    const btn = document.createElement('button');
    btn.id = 'stop-auto';
    btn.className = 'btn ghost';
    btn.style.marginTop = '16px';
    btn.textContent = '停止自动写作';
    btn.onclick = () => {
      state.autoStop = true;
      btn.disabled = true;
      btn.textContent = '正在停止…';
    };
    el.querySelector('.box').appendChild(btn);
  }
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
    body: options.body != null ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error('服务返回了非 JSON：' + text.slice(0, 120));
  }
  if (!res.ok) {
    const err = new Error(data.error || `请求失败（${res.status}）`);
    err.code = data.code;
    throw err;
  }
  return data;
}

function applyResult(data) {
  if (data && data.project) state.project = data.project;
}

function handleError(err) {
  if (err.code === 'NO_KEY') {
    toast('还没有配置 API 密钥：在 novel-studio 文件夹里新建 .key 文件，把 sk- 开头的密钥粘进去。', true);
  } else {
    toast(err.message, true);
  }
}

// ---------- 渲染 ----------

function render() {
  renderSidebar();
  renderTabs();
  const p = state.project;
  $('#title').textContent = p ? p.title : '未选择作品';
  $('#meta').textContent = p
    ? `${p.sources.length} 本书 · ${(p.chapters || []).filter((c) => c.content).length}/${(p.chapters || []).length} 章已写`
    : '';
  if (!p) {
    content.innerHTML = `<div class="card empty">左边点「＋ 新开一本」开始。<br><br>
      流程是：贴几本书进来 → 提炼骨架 → 你勾选要用的 → 定角色 → 定大纲 → 逐章写。</div>`;
    return;
  }
  const renderers = {
    sources: renderSources,
    extracts: renderExtracts,
    characters: renderCharacters,
    outline: renderOutline,
    writing: renderWriting,
    export: renderExport,
  };
  content.innerHTML = (renderers[state.tab] || renderSources)(p);
  if (state.tab === 'writing' && state.openChapter != null) renderEditor(p);
}

function renderSidebar() {
  const box = $('#projects');
  if (!state.projects.length) {
    box.innerHTML = '<div class="proj muted">还没有作品</div>';
  } else {
    box.innerHTML = state.projects
      .map(
        (p) => `<div class="proj ${state.project && state.project.id === p.id ? 'active' : ''}" data-act="open-project" data-id="${esc(p.id)}">
          ${esc(p.title)}
          <div class="sub">${p.chapters}/${p.target || 0} 章 · ${p.sources} 本素材</div>
        </div>`
      )
      .join('');
  }
  $('#status').innerHTML = state.mock
    ? '模拟模式（不调用模型）'
    : state.hasKey
      ? '已连接 · 有密钥'
      : '⚠ 未配置密钥，AI 功能不可用';
}

function renderTabs() {
  $('#tabs').innerHTML = TABS.map(
    ([key, label]) => `<button data-act="tab" data-tab="${key}" class="${state.tab === key ? 'active' : ''}">${label}</button>`
  ).join('');
}

function renderSources(p) {
  const list = p.sources.length
    ? p.sources
        .map(
          (s) => `<div class="item">
            <div class="item-head">
              <div class="item-title">${esc(s.title)} <span class="tag">${s.chars.toLocaleString()} 字</span></div>
              <button class="btn danger" data-act="del-source" data-id="${esc(s.id)}">删除</button>
            </div>
          </div>`
        )
        .join('')
    : '<div class="empty">还没有素材。把小说的文字贴进下面的框里。</div>';

  return `
  <div class="card">
    <h2>添加一本书</h2>
    <p class="hint">把你合法持有的文本贴进来。txt 文件可以直接选，也可以整段粘贴。建议每本至少贴 1 万字才有分析价值。</p>
    <label class="field"><span>书名</span><input type="text" id="src-title" placeholder="例如：某本书的名字"></label>
    <label class="field"><span>正文</span><textarea id="src-text" placeholder="把小说文本粘贴到这里…"></textarea></label>
    <div class="row">
      <button class="btn" data-act="add-source">加入素材库</button>
      <input type="file" id="src-file" accept=".txt,.md" style="max-width:260px">
      <span class="muted">选 .txt 会自动读进上面的框</span>
    </div>
  </div>
  <div class="card"><h2>素材库（${p.sources.length} 本）</h2><p class="hint">两本以上才能提炼共性；三到五本效果最好，太多会稀释。</p>${list}</div>
  <div class="card row">
    <button class="btn" data-act="tab" data-tab="extracts" ${p.sources.length ? '' : 'disabled'}>下一步：提炼骨架 →</button>
  </div>`;
}

function renderExtracts(p) {
  const a = p.analysis;
  const summary = a
    ? `<div class="card">
        <h2>拆解结果</h2>
        <p class="hint">分析时间：${esc(new Date(a.analyzedAt).toLocaleString('zh-CN'))}</p>
        ${(a.books || [])
          .map(
            (b, i) => `<div class="item">
              <div class="item-title">第 ${i + 1} 本：${esc(p.sources[i] ? p.sources[i].title : '')}</div>
              <div class="item-body">${esc(b.summary || '')}
                <div class="muted" style="margin-top:6px">世界观：${esc(b.world || '')}　金手指：${esc(b.goldenFinger || '')}　节奏：${esc(b.pacing || '')}</div>
              </div>
            </div>`
          )
          .join('')}
        ${a.rhythm ? `<div class="item"><div class="item-title">节奏规律</div><div class="item-body">钩子：${esc(a.rhythm.hookFrequency || '')}\n高潮：${esc(a.rhythm.climaxPattern || '')}\n单章：${esc(a.rhythm.chapterPattern || '')}</div></div>` : ''}
      </div>`
    : '';

  const groups = {};
  const order = ['essence', 'world', 'goldenFinger', 'conflict', 'pacing', 'style', 'twist', 'passage'];
  for (const item of p.extracts || []) {
    (groups[item.type] = groups[item.type] || []).push(item);
  }
  const adoptedCount = (p.extracts || []).filter((e) => e.adopted).length;

  const sections = order
    .filter((type) => groups[type])
    .map(
      (type) => `
      <div class="card">
        <h2>${TYPE_LABEL[type] || type}</h2>
        <p class="hint">勾选你认可的部分，这些会被带进后面的角色和大纲。</p>
        ${groups[type]
          .map(
            (e) => `<div class="item ${e.adopted ? 'picked' : ''}">
              <div class="item-head">
                <input type="checkbox" ${e.adopted ? 'checked' : ''} data-act="toggle-extract" data-id="${esc(e.id)}">
                <div style="flex:1">
                  <div class="item-title">${esc(e.title)}</div>
                  <div class="item-body" contenteditable="true" data-edit="extract" data-id="${esc(e.id)}">${esc(e.content)}</div>
                </div>
              </div>
            </div>`
          )
          .join('')}
      </div>`
    )
    .join('');

  return `
  <div class="card">
    <h2>提炼骨架</h2>
    <p class="hint">会逐本拆出世界观、金手指、冲突模式、节奏、文风，再挑出精彩段落和转折。这会消耗模型额度，一本大约几分钱。</p>
    <div class="row">
      <label class="field" style="margin:0;max-width:220px"><span>每本取样字数</span>
        <select id="sample-chars">
          <option value="8000">8000 字（省）</option>
          <option value="12000" selected>12000 字（推荐）</option>
          <option value="20000">20000 字（细）</option>
        </select>
      </label>
      <button class="btn" data-act="analyze">${p.analysis ? '重新提炼' : '开始提炼'}</button>
      <span class="muted">已选 ${adoptedCount} 条素材</span>
    </div>
  </div>
  ${summary}
  ${sections || (p.analysis ? '' : '<div class="card empty">还没有提炼结果。</div>')}
  ${p.extracts.length ? `<div class="card row"><button class="btn" data-act="tab" data-tab="characters">下一步：定角色 →</button></div>` : ''}`;
}

function characterFields(c) {
  const fields = [
    ['role', '身份'],
    ['age', '年龄'],
    ['personality', '性格'],
    ['want', '欲望'],
    ['wound', '恐惧/创伤'],
    ['secret', '秘密'],
    ['appearance', '外貌'],
    ['arc', '变化'],
    ['relations', '关系'],
  ];
  return `<div class="grid3">${fields
    .map(
      ([key, label]) =>
        `<label class="field"><span>${label}</span><input type="text" value="${esc(c[key] || '')}" data-edit="char" data-id="${esc(c.id)}" data-key="${key}"></label>`
    )
    .join('')}</div>`;
}

function renderCharacters(p) {
  const list = p.characters.length
    ? p.characters
        .map(
          (c) => `<div class="item ${c.adopted ? 'picked' : ''}">
            <div class="item-head">
              <input type="checkbox" ${c.adopted ? 'checked' : ''} data-act="toggle-char" data-id="${esc(c.id)}">
              <div class="item-title">
                <input type="text" value="${esc(c.name)}" data-edit="char" data-id="${esc(c.id)}" data-key="name" style="max-width:220px;font-weight:600">
                <span class="tag">${c.origin === 'ai' ? 'AI 建议' : '我加的'}</span>
                ${c.adopted ? '<span class="tag adopted">已采用</span>' : '<span class="tag">未采用</span>'}
              </div>
              <button class="btn danger" data-act="del-char" data-id="${esc(c.id)}">删除</button>
            </div>
            ${characterFields(c)}
          </div>`
        )
        .join('')
    : '<div class="empty">还没有角色。</div>';

  const adopted = p.characters.filter((c) => c.adopted).length;
  return `
  <div class="card">
    <h2>角色</h2>
    <p class="hint">先让 AI 提一份建议，你再逐条改。勾选表示"采用"，只有采用的会进入大纲和正文。</p>
    <div class="row">
      <button class="btn" data-act="suggest-chars">让 AI 出角色建议</button>
      <button class="btn ghost" data-act="add-char">手动加一个</button>
      <span class="muted">已采用 ${adopted} 个</span>
    </div>
  </div>
  ${list}
  <div class="card row"><button class="btn" data-act="tab" data-tab="outline">下一步：定大纲 →</button></div>`;
}

function renderOutline(p) {
  const s = p.settings;
  const chapters = p.chapters || [];
  return `
  <div class="card">
    <h2>这本书由你定</h2>
    <p class="hint">这几项决定了 AI 往哪个方向写。改完自动保存。</p>
    <div class="grid2">
      <label class="field"><span>一句话故事</span><input type="text" data-edit="setting" data-key="premise" value="${esc(s.premise)}" placeholder="一个想活命的刑侦顾问，被迫帮凶手破案"></label>
      <label class="field"><span>主线走势</span><input type="text" data-edit="setting" data-key="direction" value="${esc(s.direction)}" placeholder="从被追杀，到反杀，到掀翻幕后"></label>
      <label class="field"><span>节奏偏好</span><input type="text" data-edit="setting" data-key="pacing" value="${esc(s.pacing)}" placeholder="每 3 章一个小反转，每 10 章一次阶段胜利"></label>
      <label class="field"><span>文风</span><input type="text" data-edit="setting" data-key="tone" value="${esc(s.tone)}" placeholder="短句、冷叙述、少形容词"></label>
      <label class="field"><span>总章数</span><input type="number" min="1" max="200" data-edit="setting" data-key="targetChapters" value="${s.targetChapters}"></label>
      <label class="field"><span>每章字数</span><input type="number" min="500" max="8000" step="100" data-edit="setting" data-key="wordsPerChapter" value="${s.wordsPerChapter}"></label>
    </div>
    <label class="field"><span>必须避免（禁忌）</span><input type="text" data-edit="setting" data-key="constraints" value="${esc(s.constraints)}" placeholder="不要系统流、不要无脑打脸、主角不能降智"></label>
    <div class="row">
      <button class="btn" data-act="suggest-outline">让 AI 按这些条件排大纲</button>
      <span class="muted">会生成 ${s.targetChapters} 章，已有正文的章节不会被覆盖</span>
    </div>
  </div>
  ${p.outlineMeta && p.outlineMeta.logline ? `<div class="card"><h2>AI 给的一句话故事</h2><p>${esc(p.outlineMeta.logline)}</p><p class="muted">主题：${esc(p.outlineMeta.theme || '')}</p></div>` : ''}
  <div class="card">
    <h2>章节大纲（${chapters.length} 章）</h2>
    <p class="hint">标题和目标都能直接改。目标写清"谁要做什么、遇到什么阻力、结尾留什么钩子"，正文就会照着写。</p>
    ${chapters.length
      ? chapters
          .map(
            (c) => `<div class="item">
              <div class="row" style="align-items:flex-start">
                <div class="muted" style="width:54px;padding-top:8px">第${c.index}章</div>
                <div style="flex:1">
                  <input type="text" value="${esc(c.title)}" data-edit="chapter" data-index="${c.index}" data-key="title" style="margin-bottom:6px;font-weight:600">
                  <textarea data-edit="chapter" data-index="${c.index}" data-key="goal" style="min-height:60px">${esc(c.goal)}</textarea>
                </div>
              </div>
            </div>`
          )
          .join('')
      : '<div class="empty">还没有大纲。</div>'}
  </div>
  <div class="card row"><button class="btn" data-act="tab" data-tab="writing">下一步：开始写 →</button></div>`;
}

function renderWriting(p) {
  const chapters = p.chapters || [];
  const done = chapters.filter((c) => c.content);
  const list = chapters.length
    ? chapters
        .map(
          (c) => `<div class="chapter ${state.openChapter === c.index ? 'open' : ''}">
            <div class="no">${c.index}</div>
            <div class="title">${esc(c.title)}
              <div class="goal">${esc((c.goal || '').slice(0, 70))}</div>
            </div>
            <span class="tag ${c.content ? 'done' : 'empty'}">${c.content ? '已写' : '未写'}</span>
            <div class="words">${c.words ? c.words + ' 字' : ''}</div>
            <button class="btn ghost" data-act="open-chapter" data-index="${c.index}">${c.content ? '编辑' : '写这章'}</button>
          </div>`
        )
        .join('')
    : '<div class="empty">还没有章节。先去「④ 大纲」让 AI 排一份，或者自己手写大纲。</div>';

  return `
  <div class="card">
    <h2>写作</h2>
    <p class="hint">可以一章一章写，也可以让它一口气写完剩下的。中途随时能停，写完的章节你都能改。</p>
    <div class="row">
      <button class="btn" data-act="auto-write" ${chapters.length ? '' : 'disabled'}>自动写完全部（${done.length}/${chapters.length} 已完成）</button>
      <label class="row" style="gap:6px">
        <input type="checkbox" data-edit="setting" data-key="autoContinue" ${p.settings.autoContinue ? 'checked' : ''}>
        <span class="muted">记住"自动续写"偏好</span>
      </label>
    </div>
  </div>
  <div class="card">${list}</div>
  <div id="editor-slot"></div>`;
}

function renderEditor(p) {
  const slot = $('#editor-slot');
  if (!slot) return;
  const c = p.chapters.find((x) => x.index === state.openChapter);
  if (!c) {
    slot.innerHTML = '';
    return;
  }
  slot.innerHTML = `
  <div id="editor">
    <div class="row" style="margin-bottom:10px">
      <strong>第 ${c.index} 章 · ${esc(c.title)}</strong>
      <span class="muted">${c.words || 0} 字</span>
      <div style="margin-left:auto" class="row">
        <button class="btn" data-act="gen-chapter" data-index="${c.index}">${c.content ? '重新生成' : 'AI 写这章'}</button>
        <button class="btn ghost" data-act="save-chapter" data-index="${c.index}">保存我的手改</button>
        <button class="btn ghost" data-act="close-editor">收起</button>
      </div>
    </div>
    <p class="muted" style="font-size:12px;margin:0 0 8px">本章目标：${esc(c.goal || '（没写目标）')}</p>
    <textarea id="chapter-text" placeholder="在这里写，或者点「AI 写这章」让它起草，你再改。">${esc(c.content || '')}</textarea>
  </div>`;
}

function renderExport(p) {
  const done = (p.chapters || []).filter((c) => c.content);
  const words = done.reduce((sum, c) => sum + (c.words || 0), 0);
  return `
  <div class="card">
    <h2>导出</h2>
    <p class="hint">把已写的章节合成一个 Markdown 文件，可以直接拿去排版或发布。</p>
    <div class="row">
      <div><span class="muted">已写章节</span><br><strong style="font-size:22px">${done.length}</strong> 章</div>
      <div style="margin-left:24px"><span class="muted">总字数</span><br><strong style="font-size:22px">${words.toLocaleString()}</strong></div>
      <div style="margin-left:auto"><a class="btn" href="/api/projects/${esc(p.id)}/export" download>下载全本 .md</a></div>
    </div>
  </div>
  <div class="card">
    <h2>提醒</h2>
    <p class="hint" style="margin:0">这里生成的是基于"骨架"的新作品。如果输出跟某本原书在情节、人物、句子层面高度相似，那就是侵权，需要重写。骨架可以学，血肉必须自己长。</p>
  </div>`;
}

// ---------- 事件 ----------

document.addEventListener('click', async (e) => {
  const target = e.target.closest('[data-act]');
  if (!target) return;
  const act = target.dataset.act;

  try {
    if (act === 'new-project') {
      const title = prompt('新作品名字（可以之后改）', '新书');
      if (title == null) return;
      const data = await api('/api/projects', { method: 'POST', body: { title } });
      state.project = data.project;
      state.tab = 'sources';
      await refreshProjects();
      render();
      return;
    }
    if (act === 'open-project') {
      const data = await api(`/api/projects/${target.dataset.id}`);
      state.project = data.project;
      state.openChapter = null;
      render();
      return;
    }
    if (act === 'tab') {
      state.tab = target.dataset.tab;
      render();
      return;
    }
    const p = state.project;
    if (!p) return;

    if (act === 'add-source') {
      const title = $('#src-title').value.trim();
      const text = $('#src-text').value.trim();
      if (!text) return toast('正文是空的', true);
      busy(true, '正在保存素材…');
      const data = await api(`/api/projects/${p.id}/sources`, { method: 'POST', body: { title, text } });
      applyResult(data);
      busy(false);
      render();
      toast('已加入素材库');
      return;
    }
    if (act === 'del-source') {
      if (!confirm('删除这本书的素材？')) return;
      const data = await api(`/api/projects/${p.id}/sources/${target.dataset.id}`, { method: 'DELETE' });
      applyResult(data);
      render();
      return;
    }
    if (act === 'analyze') {
      busy(true, '正在逐本拆解骨架，大约 30–90 秒…');
      const data = await api(`/api/projects/${p.id}/analyze`, {
        method: 'POST',
        body: { sampleChars: Number($('#sample-chars').value) },
      });
      applyResult(data);
      busy(false);
      render();
      toast('提炼完成，勾选你要用的部分');
      return;
    }
    if (act === 'toggle-extract') {
      const data = await api(`/api/projects/${p.id}/extracts/${target.dataset.id}`, {
        method: 'PATCH',
        body: { adopted: target.checked },
      });
      applyResult(data);
      render();
      return;
    }
    if (act === 'suggest-chars') {
      busy(true, '正在设计角色…');
      const data = await api(`/api/projects/${p.id}/characters`, { method: 'POST', body: { suggest: true } });
      applyResult(data);
      busy(false);
      render();
      toast('角色建议已生成，逐条改吧');
      return;
    }
    if (act === 'add-char') {
      const name = prompt('角色名字', '新角色');
      if (!name) return;
      const data = await api(`/api/projects/${p.id}/characters`, { method: 'POST', body: { name } });
      applyResult(data);
      render();
      return;
    }
    if (act === 'toggle-char') {
      const data = await api(`/api/projects/${p.id}/characters/${target.dataset.id}`, {
        method: 'PATCH',
        body: { adopted: target.checked },
      });
      applyResult(data);
      render();
      return;
    }
    if (act === 'del-char') {
      if (!confirm('删除这个角色？')) return;
      const data = await api(`/api/projects/${p.id}/characters/${target.dataset.id}`, { method: 'DELETE' });
      applyResult(data);
      render();
      return;
    }
    if (act === 'suggest-outline') {
      busy(true, '正在排大纲，大约 30–90 秒…');
      const data = await api(`/api/projects/${p.id}/outline`, { method: 'POST', body: {} });
      applyResult(data);
      busy(false);
      render();
      toast('大纲已生成，可以直接改');
      return;
    }
    if (act === 'open-chapter') {
      state.openChapter = Number(target.dataset.index);
      render();
      return;
    }
    if (act === 'close-editor') {
      state.openChapter = null;
      render();
      return;
    }
    if (act === 'save-chapter') {
      const text = $('#chapter-text').value;
      busy(true, '保存中…');
      const data = await api(`/api/projects/${p.id}/chapters/${target.dataset.index}`, {
        method: 'PATCH',
        body: { content: text },
      });
      applyResult(data);
      busy(false);
      render();
      toast('已保存');
      return;
    }
    if (act === 'gen-chapter') {
      if (!confirm(`生成第 ${target.dataset.index} 章？已有内容会被覆盖。`)) return;
      busy(true, `正在写第 ${target.dataset.index} 章…`);
      const data = await api(`/api/projects/${p.id}/chapters/${target.dataset.index}/generate`, { method: 'POST' });
      applyResult(data);
      busy(false);
      render();
      toast('写好了');
      return;
    }
    if (act === 'auto-write') {
      await autoWrite();
      return;
    }
  } catch (err) {
    busy(false);
    handleError(err);
  }
});

// 编辑类：失焦时保存
document.addEventListener('change', async (e) => {
  const el = e.target.closest('[data-edit]');
  if (!el) return;
  const p = state.project;
  if (!p) return;
  const kind = el.dataset.edit;
  try {
    if (kind === 'setting') {
      const key = el.dataset.key;
      let value = el.type === 'checkbox' ? el.checked : el.value;
      if (el.type === 'number') value = Number(value) || 0;
      const data = await api(`/api/projects/${p.id}`, { method: 'PATCH', body: { settings: { [key]: value } } });
      applyResult(data);
      return;
    }
    if (kind === 'extract') {
      const data = await api(`/api/projects/${p.id}/extracts/${el.dataset.id}`, {
        method: 'PATCH',
        body: { content: el.textContent },
      });
      applyResult(data);
      toast('已保存');
      return;
    }
    if (kind === 'char') {
      const data = await api(`/api/projects/${p.id}/characters/${el.dataset.id}`, {
        method: 'PATCH',
        body: { [el.dataset.key]: el.value },
      });
      applyResult(data);
      return;
    }
    if (kind === 'chapter') {
      const data = await api(`/api/projects/${p.id}/chapters/${el.dataset.index}`, {
        method: 'PATCH',
        body: { [el.dataset.key]: el.value },
      });
      applyResult(data);
      return;
    }
  } catch (err) {
    handleError(err);
  }
});

document.addEventListener('change', (e) => {
  if (e.target.id === 'src-file') {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      $('#src-text').value = reader.result;
      if (!$('#src-title').value) $('#src-title').value = file.name.replace(/\.(txt|md)$/i, '');
      toast(`已读入 ${file.name}（${String(reader.result).length.toLocaleString()} 字）`);
    };
    reader.readAsText(file, 'utf-8');
  }
});

async function autoWrite() {
  state.autoStop = false;
  state.autoWriting = true;
  const p = state.project;
  let guard = 0;
  while (!state.autoStop && guard < 200) {
    guard++;
    const next = (state.project.chapters || []).find((c) => !c.content);
    if (!next) break;
    busy(true, `自动写作中：第 ${next.index} 章 / 共 ${state.project.chapters.length} 章`, true);
    try {
      const data = await api(`/api/projects/${state.project.id}/chapters/${next.index}/generate`, { method: 'POST' });
      applyResult(data);
      render();
    } catch (err) {
      busy(false);
      state.autoWriting = false;
      handleError(err);
      return;
    }
  }
  busy(false);
  state.autoWriting = false;
  render();
  toast(state.autoStop ? '已按你的要求停下' : '全部写完了');
}

async function refreshProjects() {
  const data = await api('/api/projects');
  state.projects = data.projects;
}

async function boot() {
  try {
    const health = await api('/api/health');
    state.hasKey = health.hasKey;
    state.mock = health.mock;
    await refreshProjects();
    if (state.projects.length) {
      const data = await api(`/api/projects/${state.projects[0].id}`);
      state.project = data.project;
    }
    render();
  } catch (err) {
    content.innerHTML = `<div class="card empty">连不上本地服务：${esc(err.message)}</div>`;
  }
}

boot();
