(() => {
  'use strict';
  const cfg = window.FRAME_CONFIG || {};
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = $('#toast');
  let toastTimer;
  function say(msg, isErr) {
    toast.textContent = msg; toast.className = 'toast' + (isErr ? ' err' : ''); toast.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (toast.hidden = true), 3500);
  }

  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY || !window.supabase) {
    $('#login-msg').textContent = 'Preencha SUPABASE_URL e SUPABASE_ANON_KEY no config.js.';
    $('#login-form button').disabled = true;
    return;
  }
  const db = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

  /* ---------- Login ---------- */
  $('#login-form').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target), msg = $('#login-msg'), btn = e.target.querySelector('button');
    msg.textContent = ''; btn.disabled = true;
    const { error } = await db.auth.signInWithPassword({ email: fd.get('email'), password: fd.get('password') });
    btn.disabled = false;
    if (error) msg.textContent = 'E-mail ou senha incorretos.';
  });
  $('#logout').addEventListener('click', () => db.auth.signOut());

  async function onSession(session) {
    if (!session) { $('#app-view').hidden = true; $('#login-view').hidden = false; return; }
    const { data: ok } = await db.rpc('is_admin');
    if (!ok) {
      await db.auth.signOut();
      $('#login-msg').textContent = 'Esta conta não tem permissão de administrador.';
      return;
    }
    $('#who').textContent = session.user.email;
    $('#login-view').hidden = true; $('#app-view').hidden = false;
    loadAll();
  }
  db.auth.getSession().then(({ data }) => onSession(data.session));
  db.auth.onAuthStateChange((event, session) => { if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') onSession(session); });

  /* ---------- Abas ---------- */
  $$('.tabs button').forEach(b => b.addEventListener('click', () => {
    $$('.tabs button').forEach(x => x.classList.toggle('active', x === b));
    $$('.tab').forEach(t => (t.hidden = t.id !== 'tab-' + b.dataset.tab));
  }));

  /* ---------- Imagem: reduz e envia ---------- */
  async function shrink(file, maxW = 2200) {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, maxW / bmp.width);
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise(res => c.toBlob(res, 'image/jpeg', 0.86));
  }
  async function upload(file, folder) {
    if (!file.type.startsWith('image/')) throw new Error('Escolha um arquivo de imagem.');
    if (file.size > 25 * 1024 * 1024) throw new Error('Imagem maior que 25 MB.');
    const blob = await shrink(file);
    const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    const { error } = await db.storage.from('media').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
    if (error) throw error;
    return db.storage.from('media').getPublicUrl(path).data.publicUrl;
  }

  /* ---------- CRUD genérico (vídeos e fotos) ---------- */
  function manager({ table, form, list, folder, fields, meta }) {
    const f = $(form), ul = $(list);
    let rows = [];

    async function load() {
      const { data, error } = await db.from(table).select('*').order('position', { ascending: true }).order('id', { ascending: true });
      if (error) return say('Erro ao carregar: ' + error.message, true);
      rows = data; draw();
    }
    function draw() {
      ul.innerHTML = rows.length ? rows.map(r => `
        <li>
          <img src="${esc(r.image_url)}" alt="" loading="lazy">
          <div><h3>${esc(r.title)}<span class="badge ${r.published ? 'on' : ''}">${r.published ? 'publicado' : 'rascunho'}</span></h3><p>${esc(meta(r))}</p></div>
          <div class="row-actions" data-id="${r.id}">
            <button data-act="edit">Editar</button>
            <button data-act="toggle">${r.published ? 'Ocultar' : 'Publicar'}</button>
            <button data-act="del" class="del">Excluir</button>
          </div>
        </li>`).join('') : '<li class="empty">Nada cadastrado ainda.</li>';
    }
    function reset() { f.reset(); f.elements.id.value = ''; f.elements.published.checked = true; }
    function fill(r) {
      f.elements.id.value = r.id;
      fields.forEach(k => { if (f.elements[k]) f.elements[k].value = r[k] ?? ''; });
      f.elements.published.checked = !!r.published;
      f.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    f.addEventListener('submit', async e => {
      e.preventDefault();
      const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
      try {
        const payload = {};
        fields.forEach(k => { payload[k] = (f.elements[k].value || '').trim(); });
        payload.position = parseInt(payload.position || '0', 10) || 0;
        payload.published = f.elements.published.checked;
        if (payload.video_url === '') payload.video_url = null;
        const file = f.elements.file.files[0];
        if (file) payload.image_url = await upload(file, folder);
        if (!payload.image_url) throw new Error('Envie uma imagem ou cole o link dela.');
        const id = f.elements.id.value;
        const { error } = id ? await db.from(table).update(payload).eq('id', id) : await db.from(table).insert(payload);
        if (error) throw error;
        say('Salvo.'); reset(); load();
      } catch (err) { say(err.message || 'Não foi possível salvar.', true); }
      btn.disabled = false;
    });

    ul.addEventListener('click', async e => {
      const b = e.target.closest('button[data-act]'); if (!b) return;
      const id = b.parentElement.dataset.id, r = rows.find(x => String(x.id) === id); if (!r) return;
      if (b.dataset.act === 'edit') fill(r);
      if (b.dataset.act === 'toggle') {
        const { error } = await db.from(table).update({ published: !r.published }).eq('id', id);
        error ? say(error.message, true) : load();
      }
      if (b.dataset.act === 'del' && confirm(`Excluir "${r.title}"? Não dá para desfazer.`)) {
        const { error } = await db.from(table).delete().eq('id', id);
        error ? say(error.message, true) : (say('Excluído.'), load());
      }
    });
    return { load, reset };
  }

  const videos = manager({
    table: 'projects', form: '#video-form', list: '#video-list', folder: 'videos',
    fields: ['title', 'category', 'year', 'duration', 'video_url', 'image_url', 'position'],
    meta: r => `${r.category} · ${r.year}${r.duration ? ' · ' + r.duration : ''}${r.video_url ? '' : ' · sem link de vídeo'}`
  });
  const photos = manager({
    table: 'photos', form: '#photo-form', list: '#photo-list', folder: 'photos',
    fields: ['title', 'category', 'image_url', 'position'],
    meta: r => r.category
  });
  $$('[data-reset]').forEach(b => b.addEventListener('click', () => (b.dataset.reset === 'video-form' ? videos : photos).reset()));

  /* ---------- Mensagens ---------- */
  const msgList = $('#message-list');
  async function loadMessages() {
    const { data, error } = await db.from('contacts').select('*').order('created_at', { ascending: false });
    if (error) return say('Erro ao carregar mensagens: ' + error.message, true);
    msgList.innerHTML = data.length ? data.map(m => `
      <li><div><h3>${esc(m.name)} <span class="badge">${new Date(m.created_at).toLocaleString('pt-BR')}</span></h3>
        <p><a href="mailto:${esc(m.email)}">${esc(m.email)}</a></p><p class="body">${esc(m.message)}</p></div>
        <div class="row-actions" data-id="${m.id}"><button class="del" data-act="del">Excluir</button></div></li>`).join('')
      : '<li class="empty">Nenhuma mensagem ainda.</li>';
  }
  msgList.addEventListener('click', async e => {
    const b = e.target.closest('button[data-act=del]'); if (!b || !confirm('Excluir esta mensagem?')) return;
    const { error } = await db.from('contacts').delete().eq('id', b.parentElement.dataset.id);
    error ? say(error.message, true) : loadMessages();
  });

  function loadAll() { videos.load(); photos.load(); loadMessages(); }
})();
