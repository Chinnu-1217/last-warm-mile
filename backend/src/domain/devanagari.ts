/**
 * Amazon Transcribe (hi-IN) writes Hindi in Devanagari. The rule extractor understands romanised Hinglish, so
 * common report words are mapped to the romanised forms it already knows (D-043). Unknown words, such as
 * place names (दशाश्वमेध), are kept as they are: OpenStreetMap / Nominatim knows Hindi names.
 * Claude on Bedrock reads Devanagari directly, so this only matters for the rules path.
 */
const WORDS: Record<string, string> = {
  // people
  'लोग': 'log', 'लोगों': 'logon', 'आदमी': 'aadmi', 'व्यक्ति': 'person', 'बच्चे': 'bachche', 'बच्चा': 'bachcha', 'बच्ची': 'bachcha',
  'औरत': 'aurat', 'औरतें': 'aurtein', 'महिला': 'aurat', 'बुजुर्ग': 'buzurg', 'बूढ़े': 'buzurg', 'परिवार': 'parivar', 'जन': 'jan',
  // numbers
  'एक': 'ek', 'दो': 'do', 'तीन': 'teen', 'चार': 'char', 'पांच': 'paanch', 'पाँच': 'paanch', 'छह': 'chhe', 'छः': 'chhe',
  'सात': 'saat', 'आठ': 'aath', 'नौ': 'nau', 'दस': 'das',
  // needs
  'कंबल': 'kambal', 'कम्बल': 'kambal', 'रजाई': 'razai', 'चादर': 'chadar', 'ठंड': 'thand', 'ठंडी': 'thand', 'ठण्ड': 'thand', 'सर्दी': 'thand',
  'खाना': 'khana', 'भूख': 'bhookh', 'भूखे': 'bhookhe', 'भूखा': 'bhukha', 'रोटी': 'roti', 'चाय': 'chai',
  'दवाई': 'dawai', 'दवा': 'dawa', 'बीमार': 'bimar', 'बुखार': 'bukhar', 'डॉक्टर': 'doctor', 'डाक्टर': 'doctor', 'चोट': 'chot',
  'कपड़े': 'kapde', 'कपडे': 'kapde', 'स्वेटर': 'sweater', 'जैकेट': 'jacket', 'चप्पल': 'chappal', 'जूते': 'joote', 'टोपी': 'topi',
  'रैन बसेरा': 'rain basera', 'रैन बसेरे': 'rain basera', 'छत': 'chhat',
  // urgency
  'तुरंत': 'turant', 'जल्दी': 'jaldi', 'अभी': 'abhi', 'कांप': 'kaanp', 'काँप': 'kaanp', 'बेहोश': 'behosh', 'गीले': 'geela', 'भीग': 'bheeg',
  // place words and postpositions
  'के आस पास': 'ke aas paas', 'के पास': 'ke paas', 'के सामने': 'ke saamne', 'के बाहर': 'ke bahar', 'के पीछे': 'ke peeche',
  'के नीचे': 'ke neeche', 'के अंदर': 'ke andar', 'के ऊपर': 'ke upar', 'के बगल': 'ke bagal', 'के किनारे': 'ke kinare',
  'के नज़दीक': 'ke nazdeek', 'के नजदीक': 'ke nazdeek', 'पर': 'par', 'में': 'mein',
  'स्टेशन': 'station', 'घाट': 'ghat', 'मंदिर': 'mandir', 'गेट': 'gate', 'पुल': 'pul', 'बाजार': 'bazaar', 'बाज़ार': 'bazaar',
  'अस्पताल': 'hospital', 'चौराहा': 'chauraha', 'चौराहे': 'chauraha', 'सड़क': 'sadak', 'फ्लाईओवर': 'flyover',
  // fillers the place cleaner already skips
  'है': 'hai', 'हैं': 'hain', 'और': 'aur', 'नहीं': 'nahi', 'चाहिए': 'chahiye', 'बहुत': 'bahut', 'यहाँ': 'yahan', 'यहां': 'yahan',
};

const DEVANAGARI = '\\u0900-\\u097F';
// Longest phrases first so "के आस पास" wins over "पास"-style partial matches.
const PATTERN = new RegExp(
  `(?<![${DEVANAGARI}])(${Object.keys(WORDS).sort((a, b) => b.length - a.length).map((w) => w.replace(/\s+/g, '\\s+')).join('|')})(?![${DEVANAGARI}])`,
  'gu',
);

export function hasDevanagari(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

/** "दो लोग स्टेशन के पास, कंबल नहीं है" → "do log station ke paas, kambal nahi hai". Also ०-९ → 0-9, । → '.'. */
export function romanizeReport(text: string): string {
  if (!hasDevanagari(text)) return text;
  return text
    .replace(/[\u0966-\u096F]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/[\u0964\u0965]/g, '.')
    .replace(PATTERN, (m) => WORDS[m.replace(/\s+/g, ' ')] ?? m);
}
