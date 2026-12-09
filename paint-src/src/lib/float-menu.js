const floatMenu = className => el => {
    if (!el || el.dataset.floating) return;
    const anchor = el.offsetParent;
    if (!anchor) return;
    const a = anchor.getBoundingClientRect();
    el.style.animation = 'none';
    const cs = getComputedStyle(el);
    const left = a.left + parseFloat(cs.left);
    const bottom = window.innerHeight - a.bottom + parseFloat(cs.bottom);
    el.style.animation = '';
    el.dataset.floating = '1';
    el.classList.add(className);
    el.style.position = 'fixed';
    el.style.top = 'auto';
    el.style.right = 'auto';
    el.style.left = `${left}px`;
    el.style.bottom = `${bottom}px`;
};
export default floatMenu;
