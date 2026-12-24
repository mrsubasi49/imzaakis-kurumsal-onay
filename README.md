# İmzaAkış · Kurumsal Doküman Onay ve Dijital İmza Platformu

Şirket içi oluşturulan Word (`.docx`), Excel (`.xlsx`) ve PDF dokümanlarının departmanlar ve harici müşteriler arasında **sıralı** olarak onaylanması, her adımda **görsel dijital imza ve tarih damgası** ile PDF üzerine işlenmesi, **SHA-256 mühürleme**, **otomatik e-posta bildirimleri** ve **tam denetim izi (Audit Log)** sunan modern kurumsal web uygulaması.

## Öne Çıkan Özellikler

- **Otomatik PDF Dönüşümü ve Resmi İmza Tablosu:** Yüklenen `.docx` ve `.xlsx` dosyaları sunucu tarafında Türkçe karakter destekli (`DejaVuSans`) standart PDF’e dönüştürülür; her onayda dokümanın sonuna **Resmi Onay ve Dijital İmza Tablosu** sayfası eklenip güncellenir.
- **Dinamik Sıralı Onay Akışı:** Departmanlar (*Planlama, Üretim, Depo, Bakım, Kalite, Satınalma, Genel Müdürlük* vb.) ve harici müşteriler istenen sıraya dizilir; önceki adım onaylamadan bir sonraki aşamaya geçilmez.
- **Harici Müşteri Onayı (Misafir Magic Link):** Harici müşteriler kayıt olmadan, SHA-256 hash’li, 72 saat geçerli ve tek kullanımlık `/imza/:token` bağlantısı üzerinden dokümanı önizleyip dijital olarak imzalayabilir veya ret gerekçesiyle iade edebilir.
- **3 Modlu Görsel Dijital İmza:** Çizim (HTML5 Canvas), Yazı Tipi (3 kaligrafik stil) veya Kayıtlı/Yüklenen PNG/JPG imza görseli.
- **Kilitli Final PDF & SHA-256 Mührü:** Son onay tamamlandığında final PDF değiştirilemez olarak kilitlenir ve kriptografik SHA-256 özeti belgeye işlenir.
- **Otomatik E-posta Bildirimleri:** İsteğe bağlı kurumsal SMTP (`SMTP_ENABLED=true`, `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`) ve dahili bildirim kutusu.
- **Kurumsal Alan Adı Kısıtlaması & Yetkilendirme:** Şirket içi girişler ve dahili onay adımları yalnızca `@rmagroup.com`, `@ford.com` ve `@ford.com.tr` kurumsal e-posta adreslerine (ve tanımlı yönetici hesabına) açıktır. Kurumsal E-posta/Şifre (+ e-posta doğrulama) ve Google ile Giriş desteklenir; harici müşteri Magic Link adımları tüm müşteri e-postalarına açıktır.
- **Denetim İzi & Yönetim:** Firestore veritabanı, 5/5 güvenlik kuralları, Admin departman/kullanıcı yönetimi ve her işlem için zaman damgalı denetim izi. (`on-premise/` klasöründe FastAPI + PostgreSQL/SQLite + Docker sürümü yer alır.)

## Lokal Çalıştırma

```bash
npm install
npm run build
npm start
```

Uygulama varsayılan olarak `http://localhost:8080` adresinde başlar.
*(Opsiyonel gerçek SMTP için `SMTP_ENABLED=true`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` ortam değişkenlerini tanımlayın.)*

## Google Cloud Run Dağıtımı

```bash
npm install
npm run build
npm prune --omit=dev
gcloud alpha run deploy imzaakis \
  --source . --no-build --base-image=nodejs22 --run-upload \
  --region=europe-west1 --allow-unauthenticated
```
