document.addEventListener('DOMContentLoaded', () => {
  const input = document.getElementById('projectSearch');
  const results = document.getElementById('searchResults');
  if (!input || !results) return;
  let timer;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) {
      results.innerHTML = '<small class="muted">Enter at least 2 characters to search existing proposals.</small>';
      return;
    }
    results.innerHTML = '<div class="search-loading"><span class="spinner-border spinner-border-sm"></span> Searching projects...</div>';
    timer = setTimeout(async () => {
      try {
        const response = await fetch(`/student/search?q=${encodeURIComponent(q)}`);
        if (!response.ok) throw new Error('Search failed');
        const rows = await response.json();
        if (!rows.length) {
          results.innerHTML = '<div class="search-empty"><i class="bi bi-check-circle"></i> No matching project found. Continue with your proposal.</div>';
          return;
        }
        results.innerHTML = rows.map(p => `
          <div class="search-result">
            <div><strong>${escapeHTML(p.title)}</strong><small>${escapeHTML(p.program_name || 'Program not specified')}</small></div>
            <span class="badge text-bg-secondary">${escapeHTML(p.status)}</span>
          </div>`).join('');
      } catch (e) {
        results.innerHTML = '<small class="text-danger">Unable to search right now. Please try again.</small>';
      }
    }, 300);
  });
});
function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
