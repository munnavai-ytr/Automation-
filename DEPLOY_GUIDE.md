# ধাপে ধাপে ডিপ্লয় গাইড

## ধাপ ১: GitHub এ push করো

আমি তোমার GitHub এ সরাসরি push করতে পারিনি (এই সেশনের GitHub অ্যাকাউন্ট লিংক করা নেই), তাই কোডটা তোমাকে দুইভাবে দিচ্ছি:
- `automation-app.tar.gz` — পুরো কোড (zip)
- `automation-app.bundle` — গিট history সহ (রিকমেন্ডেড, কারণ কমিট মেসেজ থাকবে)

**তোমার নিজের কম্পিউটারে বা Termux/যেকোনো জায়গায় যেখানে git আছে, সেখানে এই কমান্ডগুলো চালাও:**

```bash
# bundle থেকে ক্লোন করো
git clone automation-app.bundle automation-app
cd automation-app

# তোমার GitHub repo কে remote হিসেবে যোগ করো
git remote add origin https://github.com/munnavai-ytr/Automation-.git

# push করো (তোমার নতুন token ব্যবহার করে, prompt এ username চাইলে যেকোনো কিছু দিলেই হবে, password এর জায়গায় token পেস্ট করো)
git push -u origin main
```

যদি GitHub তোমার থেকে username/password চায়, username এর জায়গায় তোমার GitHub ইউজারনেম আর password এর জায়গায় Personal Access Token পেস্ট করবে।

**বিকল্প:** GitHub Desktop অ্যাপ ব্যবহার করেও zip ফাইলটা এক্সট্রাক্ট করে "Add existing repository" দিয়ে push করতে পারো — কোনো কমান্ড লাইন ছাড়াই।

---

## ধাপ ২: Supabase প্রজেক্ট বানাও

1. [supabase.com](https://supabase.com) এ গিয়ে সাইন আপ/লগইন করো
2. **New Project** ক্লিক করো, নাম দাও (যেমন `automation`), একটা পাসওয়ার্ড সেট করো, রিজিওন সিলেক্ট করো (Singapore সবচেয়ে কাছে)
3. প্রজেক্ট তৈরি হতে ১-২ মিনিট লাগবে
4. বাম পাশের মেনু থেকে **SQL Editor** এ যাও
5. আমার দেওয়া `supabase/migrations/0001_init.sql` ফাইলের পুরো কনটেন্ট কপি করে পেস্ট করো, **Run** ক্লিক করো
   - এটা সব টেবিল, RLS পলিসি, ট্রিগার বানিয়ে দেবে
6. **Settings → API** এ যাও, তিনটা জিনিস কপি করে রাখো:
   - `Project URL` → এটা `NEXT_PUBLIC_SUPABASE_URL`
   - `anon public` key → এটা `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` key (secret) → এটা `SUPABASE_SERVICE_ROLE_KEY`

---

## ধাপ ৩: Encryption Key বানাও

তোমার টার্মিনালে (বা যেকোনো Linux/Mac টার্মিনালে, এমনকি Termux এও):

```bash
openssl rand -base64 32
```

যা আউটপুট আসবে সেটাই তোমার `VAULT_ENCRYPTION_KEY`। এটা হারিয়ে ফেললে আগের সব সেভ করা key আর ডিক্রিপ্ট করা যাবে না, তাই নিরাপদ জায়গায় রাখো।

---

## ধাপ ৪: GitHub OAuth App বানাও

1. GitHub → Settings → Developer settings → **OAuth Apps** → **New OAuth App**
2. ফিল করো:
   - **Application name**: যেকোনো নাম (যেমন "My Automation App")
   - **Homepage URL**: আপাতত `http://localhost:3000` দাও (Vercel এ ডিপ্লয় করার পর আপডেট করবে)
   - **Authorization callback URL**: `http://localhost:3000/api/github/callback`
3. **Register application** ক্লিক করো
4. **Client ID** কপি করো → এটা `GITHUB_CLIENT_ID`
5. **Generate a new client secret** ক্লিক করো, কপি করো → এটা `GITHUB_CLIENT_SECRET`

---

## ধাপ ৫: লোকালি টেস্ট করো (ঐচ্ছিক কিন্তু রিকমেন্ডেড)

```bash
cd automation-app
npm install
cp .env.example .env.local
```

এখন `.env.local` ফাইলটা খুলে উপরের সব ভ্যালু বসাও। তারপর:

```bash
npm run dev
```

ব্রাউজারে `http://localhost:3000` খুলে চেক করো লগইন পেজ আসছে কিনা।

---

## ধাপ ৬: Vercel এ ডিপ্লয় করো

1. [vercel.com](https://vercel.com) এ GitHub দিয়ে লগইন করো
2. **Add New → Project** ক্লিক করো
3. তোমার `Automation-` repo সিলেক্ট করো (import করো)
4. **Environment Variables** সেকশনে গিয়ে `.env.example` এর সবগুলো ভ্যারিয়েবল যোগ করো (উপরের ধাপ থেকে পাওয়া আসল ভ্যালুসহ)
   - `NEXT_PUBLIC_APP_URL` এখনো বসিও না, deploy হওয়ার পর URL পাবে
5. **Deploy** ক্লিক করো

ডিপ্লয় হওয়ার পর তুমি একটা URL পাবে (যেমন `automation-app-xyz.vercel.app`)।

---

## ধাপ ৭: URL গুলো আপডেট করো

1. Vercel থেকে পাওয়া URL কপি করো
2. Vercel প্রজেক্ট সেটিংসে গিয়ে `NEXT_PUBLIC_APP_URL` আর `NEXT_PUBLIC_GITHUB_REDIRECT_URI` আপডেট করো:
   - `NEXT_PUBLIC_APP_URL` = `https://automation-app-xyz.vercel.app`
   - `NEXT_PUBLIC_GITHUB_REDIRECT_URI` = `https://automation-app-xyz.vercel.app/api/github/callback`
3. GitHub OAuth App সেটিংসে ফিরে গিয়ে:
   - **Homepage URL** = `https://automation-app-xyz.vercel.app`
   - **Authorization callback URL** = `https://automation-app-xyz.vercel.app/api/github/callback`
4. Vercel এ **Redeploy** করো (এনভায়রনমেন্ট ভ্যারিয়েবল চেঞ্জ হলে রিডিপ্লয় লাগবে)

---

## ধাপ ৮: টেস্ট করো

1. তোমার Vercel URL এ গিয়ে ইমেইল দিয়ে সাইন আপ করো
2. **API Keys** পেজে গিয়ে একটা Gemini key যোগ করো, একটা মডেল সিলেক্ট করো
3. **Test All** ক্লিক করো — দেখো "ok" আসে কিনা
4. **Agent Chat** এ গিয়ে একটা মেসেজ পাঠাও, রেসপন্স আসে কিনা দেখো
5. **GitHub** পেজে গিয়ে কানেক্ট করো, একটা টেস্ট রিপোতে একটা ছোট টাস্ক দাও (যেমন "README এ একটা লাইন যোগ করো")

কোথাও কোনো এরর পেলে আমাকে স্ক্রিনশট দিয়ে বলো, ঠিক করে দেবো।
