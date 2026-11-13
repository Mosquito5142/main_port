// Service worker ของ GreenPort — ทำให้เปิดจากมือถือแบบ "เพิ่มไปหน้าจอโฮม" ได้
// และใช้งานพื้นฐานได้ตอนเน็ตหลุด (เห็นหน้าที่เคยเปิด/ข้อมูลล่าสุดที่เคยดึงไว้)
// อัปเดตเลขเวอร์ชันทุกครั้งที่แก้ไฟล์นี้ เพื่อบังคับให้แคชเก่าถูกล้าง
const VERSION = 'gp-v3';
const SHELL_CACHE = `${VERSION}-shell`;
const RUNTIME_CACHE = `${VERSION}-runtime`;
const API_CACHE = `${VERSION}-api`;
const OFFLINE_URL = '/offline.html';

// ห้ามใส่ '/' หรือหน้าอื่นที่ต้องล็อกอินไว้ตรงนี้ — ตอน install ยังไม่รู้ว่าผู้ใช้ล็อกอินหรือยัง
// ถ้า precache ตอนยังไม่ล็อกอิน คำขอจะโดน middleware เด้งไป /login แล้วดันไปแคชหน้า login
// ทับไว้ใต้คีย์ '/' ถาวร (เพราะตอน login สำเร็จ router.push/refresh เป็น soft navigation
// ไม่ผ่าน fetch handler โหมด 'navigate' ด้านล่าง เลยไม่มีจังหวะไหนมาเขียนทับแคชเก่าให้)
const SHELL_ASSETS = [OFFLINE_URL, '/manifest.webmanifest', '/favicon.svg', '/icon-192.png', '/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('gp-') && !k.startsWith(VERSION))
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return; // POST/PUT/DELETE ปล่อยผ่าน ไม่แคช
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // ไม่ยุ่งกับ Yahoo/ภายนอก

  // หน้า HTML (navigation): network-first, ถ้าหลุดใช้แคชล่าสุด, ถ้าไม่มีเลยใช้ offline.html
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          // แคชเฉพาะหน้า HTML จริงที่ได้ 200 เท่านั้น — ไม่แคช redirect (เด้งไป /login ตอนเซสชันหมด),
          // หน้า error 4xx/5xx หรือหน้า login เอง ไม่งั้นตอนเน็ตกระตุกจะได้หน้าเพี้ยนกลับมาแทนของจริง
          if (isCacheableHtml(res)) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        // เดิมเขียน `caches.match(...).then(...) || caches.match(OFFLINE_URL)` ซึ่ง || ไม่เคยทำงาน
        // (Promise เป็น truthy เสมอ) — ไม่มีแคชเมื่อไหร่ได้ undefined แล้วเบราว์เซอร์ขึ้นหน้า error แทน offline.html
        .catch(async () => (await caches.match(request)) || (await caches.match(OFFLINE_URL)) || Response.error())
    );
    return;
  }

  // ข้อมูล API: network-first, cache เป็น fallback ตอนออฟไลน์ (เห็นข้อมูลล่าสุดที่เคยดึงได้)
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(API_CACHE).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // ไฟล์ static (_next/static, รูป, ฟอนต์): cache-first เพราะไม่เปลี่ยนแล้วในแต่ละ build
  if (
    url.pathname.startsWith('/_next/static/') ||
    /\.(png|jpg|jpeg|svg|webp|ico|woff2?)$/.test(url.pathname)
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        // แคชเก่าจาก gp-v2 อาจมี 404 ค้างอยู่ — ถ้าเจอของที่ไม่ใช่ 200 ให้ทิ้งแล้วไปโหลดใหม่จากเน็ต
        if (cached && cached.ok) return cached;
        return fetch(request).then((res) => {
          // ต้นเหตุ "เว็บขึ้นมาไม่มี CSS": เดิมแคชทุกคำตอบรวมถึง 404 — พอ deploy ใหม่แล้ว
          // หน้าเก่าขอไฟล์ CSS hash เดิมที่ Vercel ไม่มีแล้ว SW จะจำ 404 นั้นไว้ถาวร
          // ต่อไปนี้แคชเฉพาะ 200 เท่านั้น
          if (res.ok && res.status === 200) {
            const copy = res.clone();
            caches.open(RUNTIME_CACHE).then((cache) => cache.put(request, copy));
          }
          return res;
        });
      })
    );
  }
});

/** หน้า HTML ที่ควรเก็บไว้ดูตอนออฟไลน์: 200 จริง, ไม่ผ่าน redirect, เป็น text/html และไม่ใช่หน้า login */
function isCacheableHtml(res) {
  if (!res || !res.ok || res.status !== 200 || res.type !== 'basic' || res.redirected) return false;
  if (!(res.headers.get('content-type') || '').includes('text/html')) return false;
  try {
    return new URL(res.url).pathname !== '/login';
  } catch {
    return false;
  }
}
