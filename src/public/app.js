(function () {
  'use strict';

  const MAX_BYTES = 500 * 1024;
  const STORAGE_KEY = 'markdocument:draft';
  const numberFormat = new Intl.NumberFormat('pt-BR');
  const BASE_PATH = document.documentElement.dataset.basePath ?? '';

  const markdownInput = document.getElementById('markdown');
  const fileInput = document.getElementById('fileInput');
  const previewBox = document.getElementById('preview');
  const previewBtn = document.getElementById('previewBtn');
  const submitBtn = document.getElementById('submitBtn');
  const stats = document.getElementById('stats');
  const toastEl = document.getElementById('toast');
  const editorPanel = document.getElementById('editorPanel');

  if (!markdownInput || !fileInput || !previewBox || !previewBtn || !submitBtn) return;

  let previewController = null;
  let previewTimer = null;
  let saveTimer = null;
  let toastTimer = null;
  let converting = false;
  let lastPreview = '';

  const EMPTY_STATE = `
    <div class="empty-state">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
        <polyline points="14 2 14 8 20 8"/>
      </svg>
      <span>Digite ou carregue um arquivo Markdown<br>para ver o preview</span>
    </div>`;

  function toast(message, type) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.className = `toast visible${type ? ` ${type}` : ''}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.className = 'toast';
    }, 4000);
  }

  function wordCount(text) {
    const trimmed = text.trim();
    return trimmed ? trimmed.split(/\s+/).length : 0;
  }

  function updateStats() {
    if (!stats) return;
    const words = wordCount(markdownInput.value);
    stats.textContent = `${numberFormat.format(words)} ${words === 1 ? 'palavra' : 'palavras'}`;
  }

  function errorMessage(data, fallback) {
    return (data && typeof data.error === 'string' && data.error) || fallback;
  }

  async function updatePreview() {
    const text = markdownInput.value;
    updateStats();
    previewBox.setAttribute('aria-busy', 'true');

    if (!text.trim()) {
      if (previewController) previewController.abort();
      lastPreview = '';
      previewBox.innerHTML = EMPTY_STATE;
      previewBox.setAttribute('aria-busy', 'false');
      return;
    }

    if (previewController) previewController.abort();
    previewController = new AbortController();
    const controller = previewController;

    try {
      const response = await fetch(`${BASE_PATH}/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ markdown: text }),
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        previewBox.innerHTML =
          `<div class="empty-state error">${escapeHtml(errorMessage(data, 'Erro ao gerar preview'))}</div>`;
        return;
      }

      if (data.html === lastPreview) return;
      lastPreview = data.html;
      previewBox.innerHTML = `<div class="preview-content">${data.html}</div>`;
    } catch (error) {
      if (error && error.name === 'AbortError') return;
      previewBox.innerHTML =
        '<div class="empty-state error">Falha de conexão ao gerar o preview</div>';
    } finally {
      if (!controller.signal.aborted) previewBox.setAttribute('aria-busy', 'false');
    }
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function schedulePreview(delay) {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(updatePreview, delay);
  }

  /* ---------- Rascunho local ---------- */

  function saveDraft() {
    try {
      localStorage.setItem(STORAGE_KEY, markdownInput.value);
    } catch {
      // localStorage indisponível (modo privado): ignora
    }
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveDraft, 600);
  }

  function restoreDraft() {
    try {
      const draft = localStorage.getItem(STORAGE_KEY);
      if (draft && !markdownInput.value.trim()) {
        markdownInput.value = draft;
        return true;
      }
    } catch {
      // ignora
    }
    return false;
  }

  window.addEventListener('beforeunload', saveDraft);

  /* ---------- Arquivo ---------- */

  async function loadFile(file) {
    if (!file) return;

    if (!/\.(md|markdown|txt)$/i.test(file.name)) {
      toast('Formato não suportado. Use .md, .markdown ou .txt.', 'error');
      return;
    }
    if (file.size > MAX_BYTES) {
      toast(`Arquivo muito grande (${(file.size / 1024).toFixed(1)}KB). Limite: 500KB.`, 'error');
      return;
    }

    try {
      markdownInput.value = await file.text();
      updateStats();
      scheduleSave();
      await updatePreview();
      toast(`Arquivo carregado: ${file.name}`, 'success');
    } catch {
      toast('Não foi possível ler o arquivo.', 'error');
    }
  }

  fileInput.addEventListener('change', (event) => {
    loadFile(event.target.files && event.target.files[0]);
    fileInput.value = '';
  });

  let dragDepth = 0;

  if (editorPanel) {
    editorPanel.addEventListener('dragenter', (event) => {
      event.preventDefault();
      dragDepth++;
      editorPanel.classList.add('dragover');
    });

    editorPanel.addEventListener('dragover', (event) => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    });

    editorPanel.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) editorPanel.classList.remove('dragover');
    });

    editorPanel.addEventListener('drop', (event) => {
      event.preventDefault();
      dragDepth = 0;
      editorPanel.classList.remove('dragover');
      const file = event.dataTransfer && event.dataTransfer.files[0];
      loadFile(file);
    });
  }

  /* ---------- Conversão ---------- */

  function titleFromMarkdown(text) {
    const match = text.match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/m);
    if (!match) return 'documento';
    const clean = match[1]
      .replace(/[*_`~]/g, '')
      .replace(/[\\/:*?"<>|]/g, '-')
      .replace(/\s+/g, ' ')
      .replace(/^[.\s]+|[.\s]+$/g, '')
      .slice(0, 120)
      .trim();
    return clean || 'documento';
  }

  function filenameFromDisposition(header, fallback) {
    if (!header) return fallback;
    const encoded = header.match(/filename\*=UTF-8''([^;]+)/i);
    if (encoded && encoded[1]) {
      try {
        return decodeURIComponent(encoded[1]);
      } catch {
        // usa o fallback abaixo
      }
    }
    const plain = header.match(/filename="([^"]+)"/i);
    return plain && plain[1] ? plain[1] : fallback;
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function generatePdf() {
    if (converting) return;

    const text = markdownInput.value;
    if (!text.trim()) {
      toast('Escreva ou carregue algum Markdown antes de gerar o PDF.', 'error');
      markdownInput.focus();
      return;
    }

    const bytes = new TextEncoder().encode(text).length;
    if (bytes > MAX_BYTES) {
      toast(`Documento muito grande (${(bytes / 1024).toFixed(1)}KB). Limite: 500KB.`, 'error');
      return;
    }

    converting = true;
    const startedAt = performance.now();
    submitBtn.disabled = true;
    submitBtn.classList.add('loading');

    try {
      const formData = new FormData();
      formData.append('markdown', text);

      const response = await fetch(`${BASE_PATH}/convert`, { method: 'POST', body: formData });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(errorMessage(data, `Falha na conversão (HTTP ${response.status})`));
      }

      const blob = await response.blob();
      const fallback = `${titleFromMarkdown(text)}.pdf`;
      const filename = filenameFromDisposition(response.headers.get('Content-Disposition'), fallback);
      downloadBlob(blob, filename);

      const seconds = ((performance.now() - startedAt) / 1000).toFixed(1);
      toast(`PDF gerado em ${seconds}s: ${filename}`, 'success');
    } catch (error) {
      toast(`Erro: ${error && error.message ? error.message : 'não foi possível gerar o PDF'}`, 'error');
    } finally {
      converting = false;
      submitBtn.disabled = false;
      submitBtn.classList.remove('loading');
    }
  }

  function downloadMarkdown() {
    const blob = new Blob([markdownInput.value], { type: 'text/markdown;charset=utf-8' });
    downloadBlob(blob, `${titleFromMarkdown(markdownInput.value)}.md`);
    toast('Markdown baixado.', 'success');
  }

  /* ---------- Eventos ---------- */

  markdownInput.addEventListener('input', () => {
    updateStats();
    schedulePreview(300);
    scheduleSave();
  });

  previewBtn.addEventListener('click', updatePreview);
  submitBtn.addEventListener('click', generatePdf);

  document.addEventListener('keydown', (event) => {
    const mod = event.ctrlKey || event.metaKey;
    if (!mod) return;

    if (event.key === 'Enter') {
      event.preventDefault();
      generatePdf();
    } else if (event.key.toLowerCase() === 's') {
      event.preventDefault();
      downloadMarkdown();
    }
  });

  /* ---------- Inicialização ---------- */

  const restored = restoreDraft();
  updateStats();
  if (restored) toast('Rascunho anterior restaurado.');
  if (markdownInput.value.trim()) {
    updatePreview();
  }
})();
