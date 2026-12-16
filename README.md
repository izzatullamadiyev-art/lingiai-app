# LingoAI — Ingliz tili va IELTS AI Ilovasi (Vercel + Android Studio)

Ushbu loyiha **Play Market (Android Studio)** hamda **Vercel** backend uchun tayyorlangan.

## 1-qadam: GitHub'ga yuklash
1. Arxivni kompyuteringizga chiqaring.
2. Yangi GitHub repository ochib, barcha fayllarni yuklang.

## 2-qadam: Vercel'ga ulash va API Key o'rnatish
1. [vercel.com](https://vercel.com) saytiga kiring va **Add New > Project** orqali GitHub repozitoriyingizni tanlang.
2. **Environment Variables** bo'limiga quyidagini qo'shing:
   - **Name:** `GEMINI_API_KEY`
   - **Value:** Google AI Studio'dan olingan Gemini API kalitingiz
3. **Deploy** tugmasini bosing. Vercel sizga manzil beradi (masalan: `https://lingoai-app.vercel.app`).

## 3-qadam: Android Studio (Play Market) uchun APK / AAB qilish
1. Ilova ichidagi **Server (Vercel URL)** maydoniga yoki `www/index.html` dagi `DEFAULT_VERCEL_URL` o'zgaruvchisiga Vercel manzilingizni kiriting.
2. Terminalda loyiha papkasida quyidagi buyruqlarni bajaring:

```bash
npm install
npx cap add android
npx cap sync android
npx cap open android
```

3. Android Studio ochilgach, **Build > Generate Signed Bundle / APK** orqali Play Market uchun `.aab` fayl yarating.
