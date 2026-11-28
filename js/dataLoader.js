window.HR10_DATA = (function () {
  const VARIANT_KEY = 'hr10_selected_variant_v11';

  function getConfigSync() {
    return window.HR10_ROUTE_CONFIG || null;
  }

  function getSelectedVariant() {
    const val = localStorage.getItem(VARIANT_KEY);
    if (val === 'all' || val === 'via_sekhpura' || val === 'via_purkhas_direct') return val;
    return 'all';
  }

  function setSelectedVariant(variantId) {
    if (variantId !== 'all' && variantId !== 'via_sekhpura' && variantId !== 'via_purkhas_direct') return;
    try { localStorage.setItem(VARIANT_KEY, variantId); } catch (e) {}
  }

  return { getConfigSync, getSelectedVariant, setSelectedVariant };
})();
