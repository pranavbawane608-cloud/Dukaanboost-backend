# DukaanBoost AI — Backend Server

हा server तुझ्या DukaanBoost app चा "मेंदू" आहे. Login आणि ६ AI tools इथून चालतात.
AI ची key (GEMINI_API_KEY) फक्त इथे राहते, app मध्ये नाही — म्हणून safe आहे.

## Render वर deploy कसं करायचं (step-by-step)

1. **Google AI Studio** वर जा → "Get API key" → free key बनव आणि copy करून ठेव. कोणाला पाठवू नको.
2. **Render.com** वर login कर (तू account बनवलं आहेस).
3. "New +" → **Web Service** निवड.
4. हा code GitHub वर टाकून connect कर, किंवा Render चा "deploy from zip/manual" पर्याय वापर.
   - जर GitHub नको असेल तर Muse ला सांग, तो दुसरा मार्ग देईल.
5. Settings असे ठेव:
   - Runtime: **Node**
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Plan: **Free**
6. **Environment** मध्ये हे ३ variables टाक:
   - `GEMINI_API_KEY` = तुझी Google AI key
   - `ADMIN_EMAIL` = तुझा स्वतःचा email (याच email ने app मध्ये login केलंस तर तू admin)
   - `JWT_SECRET` = कोणताही लांब random मजकूर (उदा. ३०-४० अक्षरं)
7. **Deploy** दाब. २-३ मिनिटांत server चालू होईल.
8. Render तुला एक URL देईल, उदा. `https://dukaanboost-backend.onrender.com`
9. तो URL Muse ला दे — तो नवीन APK मध्ये टाकून देईल. किंवा app मध्ये
   **Profile → Backend settings** मध्ये स्वतः टाकू शकतोस.
10. तपासणी: browser मध्ये `तुझा-URL/health` उघड. `{"ok":true,...,"aiConfigured":true}` दिसलं म्हणजे सगळं बरोबर.

## महत्त्वाच्या गोष्टी (प्रामाणिकपणे)

- **Free plan झोपतो:** १५ मिनिटं कोणी वापरला नाही तर server झोपतो. पुढचा वापरकर्ता
  आला की जागा व्हायला ~३०-६० सेकंद लागतात. हे normal आहे.
- **Data कायमचा नाही (free tier):** users आणि history एका file मध्ये राहतात.
  Render free वर server restart झाला तर ती file जाऊ शकते, म्हणजे accounts reset होऊ शकतात.
  दुकानदार वाढले की paid plan किंवा free database (उदा. Neon/Supabase) जोडू — Muse करून देईल.
- **Payment अजून नाही:** plan upgrade साठी आत्ता admin म्हणून तूच plan बदलायचा
  (खाली बघ). Razorpay नंतर जोडू.

## Plans आणि limits (दर महिना)

| Plan | किंमत | AI generations/महिना |
|---|---|---|
| Free | ₹0 | 10 |
| Starter | $4.99 | 100 |
| Pro | $9.99 | 500 |
| Business | $19.99 | 2000 |

## Admin म्हणून plan कसा बदलायचा

आधी app मध्ये तुझ्या ADMIN_EMAIL ने login कर, मग Muse ला सांग कोणाचा plan बदलायचा —
किंवा स्वतः हा request पाठव (token = login नंतर मिळालेला):

```
POST /api/admin/set-plan
Authorization: Bearer <token>
{ "email": "dukandaar@example.com", "plan": "pro" }
```

इतर admin endpoints: `GET /api/admin/users`, `GET /api/admin/stats`.

## Endpoints (app साठी)

- `GET /health` — server चालू आहे का
- `POST /api/auth/signup` `{name,email,password}` → `{token,user}`
- `POST /api/auth/login` `{email,password}` → `{token,user}`
- `GET /api/auth/me` → `{user}`
- `POST /api/ai/caption|poster|advertisement|product-description|campaign|logo-concept`
  `{fields:{...}}` → `{id,output,createdAt}`
- `GET /api/history`, `DELETE /api/history/:id`
- `POST /api/billing/checkout` — अजून payment connect नाही, स्पष्ट error देतो
