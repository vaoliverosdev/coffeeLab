import { bindActions } from './shared/actions.js';
import { state } from './shared/state.js';
import { initNotificationSystem } from './features/notifications.js';
import { checkAuthUI } from './features/session.js';
import { handleAuthLinksFromUrl, initGoogleLogin } from './features/auth.js';
import { route } from './router.js';
import './features/theme.js';
import './features/guided.js';
import './features/studio.js';
import './features/scan.js';
import './offline/offline.js';
import './offline/pwa.js';

window.addEventListener('hashchange', () => {
  if (location.hash.startsWith('#/reset-password?')) handleAuthLinksFromUrl();
  else route();
});

document.addEventListener('DOMContentLoaded', () => {
  checkAuthUI();
  handleAuthLinksFromUrl();
  initGoogleLogin();
  initNotificationSystem();
  const story = kind => async id => {
    const token = state.token;
    const editor = await import('./features/share.js');
    if (token && state.token === token) await editor.shareCoffeeLabStoryItem(kind, id);
  };
  bindActions(document, 'data-story', {
    coffee: story('coffee'), recipe: story('recipe'),
    beverage: story('beverage'), extraction: story('extraction'),
  });
  const appShell = document.getElementById('app');
  const appMenuToggle = document.getElementById('app-menu-toggle');
  const detectsMobileLayout = () =>
    window.matchMedia('(max-width: 1024px)').matches ||
    window.matchMedia('(pointer: coarse)').matches ||
    Math.min(window.innerWidth || 9999, window.screen?.width || 9999) <= 820;

  const isMobileLayout = () =>
    document.documentElement.classList.contains('coffee-lab-mobile') || detectsMobileLayout();

  function syncMobileLayoutClass() {
    document.documentElement.classList.toggle('coffee-lab-mobile', detectsMobileLayout());
  }

  const sidebar = document.getElementById('app-sidebar');
  const shade = document.getElementById('menu-shade');
  function syncMenu() {
    syncMobileLayoutClass();
    const mobile = isMobileLayout();
    appShell.classList.remove(mobile ? 'app-sidebar-hidden' : 'mobile-sidebar-open');
    const open = mobile && appShell.classList.contains('mobile-sidebar-open');
    sidebar.inert = mobile ? !open : appShell.classList.contains('app-sidebar-hidden');
    appMenuToggle.setAttribute('aria-expanded', String(!sidebar.inert));
    document.querySelector('#main').inert = open;
    document.querySelector('.quick-nav').inert = open;
    document.querySelector('.topbar').inert = open;
  }

  function dismiss() {
    if (!appShell.classList.contains('mobile-sidebar-open')) return;
    appShell.classList.remove('mobile-sidebar-open');
    syncMenu();
    appMenuToggle.focus();
  }

  syncMenu();
  shade.addEventListener('click', dismiss);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') dismiss();
  });
  function openMenu() {
    appShell.classList.add('mobile-sidebar-open');
    syncMenu();
    (sidebar.querySelector('.active') || sidebar.querySelector('.nav-link')).focus();
  }

  appMenuToggle.addEventListener('click', () => {
    if (isMobileLayout()) return openMenu();
    appShell.classList.toggle('app-sidebar-hidden');
    syncMenu();
  });

  let swipe;
  const cancelSwipe = () => { swipe = null; };
  appShell.addEventListener('touchstart', event => {
    cancelSwipe();
    if (!isMobileLayout() || event.touches.length !== 1 ||
        event.target.closest('input, textarea, select, [contenteditable], canvas, .ai-chat-wrapper.ai-sidebar-open') ||
        document.querySelector('.modal-overlay:not(.hidden)')) return;
    // Leave horizontal scrollers and native controls in charge of their gestures.
    for (let el = event.target; el && el !== appShell; el = el.parentElement) {
      if (el.scrollWidth > el.clientWidth && /auto|scroll/.test(getComputedStyle(el).overflowX)) return;
    }
    const touch = event.touches[0];
    swipe = { x: touch.clientX, y: touch.clientY, start: event.timeStamp };
  }, { passive: true });
  appShell.addEventListener('touchmove', event => {
    if (!swipe) return;
    const touch = event.touches[0];
    if (event.touches.length !== 1 || Math.abs(touch.clientY - swipe.y) > 42) cancelSwipe();
  }, { passive: true });
  appShell.addEventListener('touchcancel', cancelSwipe);
  appShell.addEventListener('touchend', event => {
    const origin = swipe;
    cancelSwipe();
    if (!origin || !isMobileLayout() || event.timeStamp - origin.start > 800) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - origin.x;
    if (Math.abs(dx) < 64 || Math.abs(dx) < 2 * Math.abs(touch.clientY - origin.y)) return;
    if (dx < 0) dismiss();
    else if (!appShell.classList.contains('mobile-sidebar-open')) openMenu();
  }, { passive: true });
  window.addEventListener('hashchange', handleAuthLinksFromUrl);
  window.addEventListener('hashchange', dismiss);
  window.addEventListener('resize', syncMenu);
  sidebar.querySelectorAll('.nav-link').forEach(link => link.addEventListener('click', dismiss));
  route();
});

// Navigation by keyboard and focus return for the two catalog editors.
const mainContent=document.getElementById('main');
document.getElementById('skip-main').onclick=()=>{
  mainContent.focus();
  mainContent.scrollTop=0;
};
window.addEventListener('coffee:logout',()=>{
  document.title='Coffee Lab';
  document.getElementById('route-status').textContent='';
  document.getElementById('view-loading').hidden=true;
});
for(const type of ['coffee','recipe']){
  const editor=document.getElementById(type+'-modal');
  const app=document.getElementById('app');
  let trigger, active=false;
  const targets=()=>[...editor.querySelectorAll('button,input,select,textarea,a[href],[tabindex]')]
    .filter(item=>item.tabIndex>=0 && !item.matches(':disabled') && item.getClientRects().length);
  new MutationObserver(()=>{
    const showing=!editor.classList.contains('hidden') && editor.style.display!=='none';
    if(showing===active) return;
    active=showing;
    if(showing){
      trigger=document.activeElement;
      app.inert=true;
      const title=editor.querySelector('h2');
      title.tabIndex=-1;
      title.focus({preventScroll:true});
    } else {
      app.inert=!!document.querySelector('#guided-mode-modal:not(.hidden)');
      if(trigger?.isConnected && !app.inert) trigger.focus({preventScroll:true});
      trigger=null;
    }
  }).observe(editor,{attributes:true,attributeFilter:['class','style']});
  editor.addEventListener('keydown',event=>{
    if(event.defaultPrevented || document.querySelector('dialog[open]')) return;
    if(event.key==='Escape'){
      event.preventDefault();
      document.getElementById('modal-'+type+'-close').click();
    } else if(event.key==='Tab'){
      const nodes=targets();
      const index=nodes.indexOf(document.activeElement);
      if(nodes.length && ((event.shiftKey && index<=0)||(!event.shiftKey && index===nodes.length-1))){
        event.preventDefault();
        nodes[event.shiftKey?nodes.length-1:0].focus();
      }
    }
  });
  window.addEventListener('coffee:logout',()=>editor.classList.add('hidden'));
}
