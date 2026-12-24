// إعدادات مشروع Firebase بتاع emyay
// Project settings → Your apps → Web app → Config
export const firebaseConfig = {
  apiKey: "AIzaSyAId67_3YukFjSOCNbPimk7woVeT5HjWgI",
  authDomain: "news-13f29.firebaseapp.com",
  projectId: "news-13f29",
  storageBucket: "news-13f29.firebasestorage.app",
  messagingSenderId: "126791956987",
  appId: "1:126791956987:web:5da3d057245c6a58aeb35e",
  measurementId: "G-JD9NR5VT5S"
};

// إعدادات مشروع Supabase (البيانات: الأنشطة، الأخبار، الطلبات).
// المفتاح ده عام (publishable) ومأمّن بسياسات RLS على قاعدة البيانات.
export const supabaseConfig = {
  url: "https://bdsrvhcqntmwzdkennla.supabase.co",
  key: "sb_publishable_5Auparr-JU083mqvpHd-uw_hwbU2eCA"
};
