# Moneyball FC — Merkezi Sunuculu Çok Oyunculu Web Oyunu

**10.762 oyunculu FC 27 veritabanı** ile çalışan, arkadaşların kendi telefonlarından **6 haneli oda koduyla** bağlanıp oynayabildiği Node.js + Socket.IO web oyunu.

## Özellikler
- **Sunucu Taraflı Gizlilik:** Oyuncuların adı, kulübü ve genel reytingi yalnızca sunucuda tutulur; tur bitene kadar tarayıcılara gönderilmez.
- **2–4 Kişilik Oda Sistemi:** Bir kişi oda kurup 6 haneli kodu paylaşır; diğerleri kendi telefonlarından katılır. İsterseniz eksik koltukları Yapay Zekâ (AI) menajerlerle doldurabilirsiniz.
- **Kişiye Özel Scout İpuçları:** Scout puanı harcadığınızda açılan ipucu yalnızca sizin telefonunuzda görünür.
- **Canlı Alınan Oyuncular Paneli:** Her transferden sonra tüm menajerlerin aldığı futbolcular adı, reytingi, mevkisi ve bonservisiyle canlı güncellenir.

## Bilgisayarda Çalıştırma
```bash
npm install
npm start
```
Tarayıcıdan `http://localhost:3000` adresini açın. Aynı Wi-Fi ağındaki arkadaşlarınız bilgisayarınızın yerel IP adresiyle (örneğin `http://192.168.1.25:3000`) bağlanabilir.

## Ücretsiz İnternete Yayınlama (Render.com)
1. Bu klasörü bir GitHub deposuna yükleyin.
2. [Render.com](https://render.com) üzerinde **New Web Service** seçip GitHub deponuzu bağlayın.
3. Build Command olarak `npm install`, Start Command olarak `npm start` bırakın ve **Deploy** edin. Oluşan `https://...onrender.com` linkini arkadaşlarınıza atıp her yerden oynayabilirsiniz.
