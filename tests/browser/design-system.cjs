const {test}=require('node:test');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
test('Design System: temas, foco, contraste, movimento e largura',async t=>{
  const browser=await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  const page=await browser.newPage({reducedMotion:'reduce',serviceWorkers:'block'});
  await page.goto(process.env.PUBLIC_BASE_URL+'/',{waitUntil:'domcontentloaded'});
  await page.locator('#login-email').waitFor();
  for(const width of [320,390,1280]){
    await page.setViewportSize({width,height:800});
    for(const theme of ['light','dark']){
      const result=await page.evaluate(theme=>{
        document.documentElement.dataset.theme=theme;
        const el=document.querySelector('#login-email');
        const btn=document.querySelector('#login-form .btn-primary');
        const style=getComputedStyle(btn);
        function lum(rgb){
          const [r,g,b]=rgb.match(/\d+/g).map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4);
          return .2126*r+.7152*g+.0722*b;
        }
        const ratio=(a,b)=>(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
        const f=getComputedStyle(el);
        return {theme:style.colorScheme,height:btn.offsetHeight,size:parseFloat(f.fontSize),
          contrast:ratio(lum(style.color),lum(style.backgroundColor)),
          field:ratio(lum(f.color),lum(f.backgroundColor)),
          motion:parseFloat(style.transitionDuration),overflow:document.documentElement.scrollWidth-innerWidth};
      },theme);
      assert.equal(result.theme,theme);
      assert.ok(result.height>=44 && result.size>=16 && result.contrast>=4.5 && result.field>=4.5 &&
        result.motion<=.001 && result.overflow<=1,JSON.stringify({width,...result}));
    }
  }
  await page.locator('#login-email').focus();
  await page.keyboard.press('Tab');
  assert.ok(await page.evaluate(()=>parseFloat(getComputedStyle(document.activeElement).outlineWidth)>=2));
});
