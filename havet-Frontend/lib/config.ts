/** Change the employer here. The role name lives in locales/*.json ("role"). */
export const COMPANY = "Havet AI";
export const INTERVIEW = {
  role: "Warehouse Associate",
  location: "Pune",
  roleQuestions: {
    en: [
      "How would you make sure several orders are packed accurately when you are working under time pressure?",
      "What would you do if you found a damaged product while preparing an order?",
    ],
    hi: [
      "समय के दबाव में कई ऑर्डर पैक करते समय आप हर ऑर्डर की सटीकता कैसे सुनिश्चित करेंगे?",
      "ऑर्डर तैयार करते समय अगर आपको कोई क्षतिग्रस्त उत्पाद मिले, तो आप क्या करेंगे?",
    ],
    mr: [
      "वेळेचा दबाव असताना अनेक ऑर्डर पॅक करताना प्रत्येक ऑर्डर अचूक असल्याची खात्री कशी कराल?",
      "ऑर्डर तयार करताना एखादे खराब झालेले उत्पादन आढळल्यास तुम्ही काय कराल?",
    ],
  },
} as const;
/** Blue tick beside the company name. Only keep this on if you really verify employers. */
export const VERIFIED = true;
/** Optional. Adds a "Call for help" button, e.g. NEXT_PUBLIC_HELP_PHONE=+91XXXXXXXXXX */
export const HELP_PHONE = process.env.NEXT_PUBLIC_HELP_PHONE ?? "";

export const MAX_VOICE_SECONDS = 60;
export const MAX_VOICE_BYTES = 2 * 1024 * 1024;
