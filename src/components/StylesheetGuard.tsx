/**
 * กันเคส "เปิดเว็บมาแล้วไม่มี CSS ต้องกดรีเฟรชเอง"
 *
 * หลังหน้าโหลดเสร็จ (window load) เช็คว่าไฟล์ CSS ของ Next (/_next/static/css/*) โหลดได้จริงไหม
 * ถ้ามีไฟล์ไหนโหลดไม่ขึ้น (404 จาก build เก่า, เน็ตกระตุก, แคชของ service worker เพี้ยน)
 * จะล้างแคช gp-* ของ service worker แล้วรีโหลดหน้าให้เองหนึ่งครั้ง
 * จำเวลาไว้ใน sessionStorage กันรีโหลดวนไม่จบถ้าเซิร์ฟเวอร์พังจริง
 *
 * เป็น inline script ธรรมดา (ไม่ใช่ client component) เพื่อให้ทำงานได้แม้ JS ของ React ยังโหลดไม่ครบ
 */
const GUARD_SCRIPT = `(function () {
  var KEY = 'gp-css-heal';
  function broken(link) {
    try {
      return !link.sheet || link.sheet.cssRules.length === 0;
    } catch (e) {
      return false;
    }
  }
  function check() {
    var links = document.querySelectorAll('link[rel="stylesheet"][href*="/_next/static/css/"]');
    var bad = false;
    for (var i = 0; i < links.length; i++) if (broken(links[i])) bad = true;
    if (!bad) return;
    var last = Number(sessionStorage.getItem(KEY) || 0);
    if (Date.now() - last < 30000) return;
    sessionStorage.setItem(KEY, String(Date.now()));
    var clear = window.caches
      ? caches.keys().then(function (keys) {
          return Promise.all(keys.filter(function (k) { return k.indexOf('gp-') === 0; }).map(function (k) { return caches.delete(k); }));
        })
      : Promise.resolve();
    clear.catch(function () {}).then(function () { location.reload(); });
  }
  if (document.readyState === 'complete') setTimeout(check, 0);
  else window.addEventListener('load', function () { setTimeout(check, 0); });
})();`;

export default function StylesheetGuard() {
  return <script dangerouslySetInnerHTML={{ __html: GUARD_SCRIPT }} />;
}
