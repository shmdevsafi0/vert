import { useState } from 'react';
import { MessageCircle, X, Phone } from 'lucide-react';

interface Contact {
  name: string;
  role: string;
  phone: string;
  whatsappLink: string;
}

const contacts: Contact[] = [
  {
    name: 'Walid',
    role: 'مسؤول المشروع',
    phone: '+212 646 610 766',
    whatsappLink: 'https://wa.me/212646610766',
  },
  {
    name: 'Adnane',
    role: 'التطوير والمشاكل والشكاوى',
    phone: '+212 675 202 336',
    whatsappLink: 'https://wa.me/212675202336',
  },
];

export default function ContactWidget() {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      {/* Contact Button */}
      {!isOpen && (
        <button
          onClick={() => setIsOpen(true)}
          className="btn btn-accent fixed bottom-6 start-6 rounded-full p-4 shadow-lg shadow-brand-900/25 hover:shadow-xl z-40"
          aria-label="فتح جهات الاتصال"
          title="اتصل بنا"
        >
          <Phone size={24} />
        </button>
      )}

      {/* Contact Window */}
      {isOpen && (
        <div className="fixed bottom-6 start-6 w-96 max-h-96 bg-white rounded-xl border border-brand-100 shadow-2xl flex flex-col z-50 animate-fade-in">
          {/* Header */}
          <div className="shm-gradient text-white p-4 rounded-t-xl flex items-center justify-between">
            <div>
              <h3 className="font-bold">اتصل بنا</h3>
              <p className="text-xs opacity-90">فريق SHM</p>
            </div>
            <button
              onClick={() => setIsOpen(false)}
              className="btn-icon h-8 w-8 text-white hover:bg-white/20 active:bg-white/30"
            >
              <X size={20} />
            </button>
          </div>

          {/* Contacts List */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {contacts.map((contact, idx) => (
              <a
                key={idx}
                href={contact.whatsappLink}
                target="_blank"
                rel="noopener noreferrer"
                className="block bg-brand-50 hover:bg-brand-100 active:bg-brand-200 border border-brand-100 hover:border-brand-300 rounded-lg p-4 transition-all"
              >
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <h4 className="font-semibold text-brand-900">
                      {contact.name}
                    </h4>
                    <p className="text-xs text-brand-900/70 mt-1">
                      {contact.role}
                    </p>
                    <p className="text-sm text-brand-700 font-medium mt-2">
                      {contact.phone}
                    </p>
                  </div>
                  <div className="ms-4 flex-shrink-0">
                    <MessageCircle className="text-brand-700" size={24} />
                  </div>
                </div>
              </a>
            ))}
          </div>

          {/* Info Footer */}
          <div className="border-t border-brand-100 bg-brand-50 p-3 rounded-b-lg text-center">
            <p className="text-xs text-brand-900/70">
              انقر على جهة اتصال لفتح واتساب
            </p>
          </div>
        </div>
      )}
    </>
  );
}
