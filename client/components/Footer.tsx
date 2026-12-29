export default function Footer() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="bg-gradient-to-br from-brand-900 via-brand-900 to-brand-800 text-white py-12 mt-auto">
      <div className="container mx-auto px-4">
        {/* Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-8">
          {/* About */}
          <div>
            <div className="mb-4 flex items-center gap-3">
              <img src="/assets/logos/shm-safi.png" alt="Scoutisme Hassaniya Marocain" className="h-16 w-16 rounded-xl bg-white ring-1 ring-brand-500/30 p-1 object-contain" />
              <img src="/assets/logos/kachafa.png" alt="بوابة الكشافة" className="h-16 w-16 rounded-xl bg-white ring-1 ring-brand-500/30 p-1 object-contain" />
              <h3 className="text-lg font-bold text-white">SHM · الكشافة</h3>
            </div>
            <p className="text-brand-100/70 text-sm">
              منصة إدارة وإشراف لقادة الكشافة في الكشفية الحسنية المغربية.
            </p>
          </div>

          {/* Info */}
          <div>
            <h3 className="text-lg font-bold text-brand-100 mb-4">ℹ️ معلومات</h3>
            <p className="text-sm text-brand-100/60">
              <span className="block">بوابة الإصدار 3.4</span>
              <span className="block">{currentYear} © SHM</span>
              <span className="block text-xs mt-2">جميع الحقوق محفوظة</span>
              <span className="block text-xs mt-2">من إنشاء ADNANE BELKHADIR لصالح الكشافة الحسنية المغربية.</span>
              <span className="block text-xs mt-2" dir="rtl">تم تطوير هذه المنصة من قبل عدنان بلخدير، رئيس خلية المشاريع بفوج عمر الفاروق، مجموعة الأمل، فرع آسفي، الجمعية الكشفية الحسنية المغربية، لصالح فوج عمر الفاروق.</span>
            </p>
          </div>
        </div>

        {/* Copyright */}
        <div className="border-t border-brand-700/60 pt-8 text-center">
          <p className="text-brand-100/70 text-sm">
            &copy; {currentYear} بوابة الكشافة SHM. جميع الحقوق محفوظة.
          </p>
          <p className="text-brand-200/60 text-xs mt-2">
            منصة إدارة الفرق والإشراف على الأعضاء
          </p>
        </div>
      </div>
    </footer>
  );
}
