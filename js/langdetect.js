// Sprache eines Textes erkennen (v1.4 CARVIS Voice, D-069) – klein, offline, ohne Abhängigkeiten.
// Zweck: Antworten in einer anderen der 9 Sprachen mit einer passenden Stimme vorlesen. Zählt typische Funktionswörter;
// liefert nur bei klarem Abstand ein Ergebnis, sonst null (dann bleibt die eingestellte Sprache). Keine Netzanfrage.
const W = {
  en: 'the and is are you to of in that it for with this what how can not your have be was will would there',
  de: 'der die das und ist nicht ich du sie ein eine mit für auf auch wie was sich dem den des zu kann wird bitte',
  fr: 'le la les et est une des pour pas que qui dans avec sur vous je il elle ce cette sont mais comme',
  it: 'il lo la gli le e è un una per non che di da con sono questo come anche più ma ho hai',
  es: 'el la los las y es un una para no que de en con por como pero más este esta son tu está',
  pt: 'o a os as e é um uma para não que de em com por como mas mais este esta são você está',
  nl: 'de het een en is niet ik je jij dat die met voor op ook hoe wat zijn van maar dit kan wordt',
  pl: 'i w na nie jest to że się z do co jak ale czy jestem tak dla od być są mi',
  tr: 've bir bu da de ne için ile ben sen o mı mi mu değil var yok çok ama gibi nasıl daha şey bana beni',
};
const SETS = Object.fromEntries(Object.entries(W).map(([k, v]) => [k, new Set(v.split(' '))]));
// eindeutige Zeichen helfen bei kurzen Texten
const CHARS = { de: /[äöüß]/, pl: /[ąćęłńśźż]/, es: /[ñ¿¡]/, pt: /[ãõ]/, fr: /[œèêëàâç]/, it: /\b(è|perché|più)\b/, tr: /[ğış]/ };

/** Liefert 'en' | 'de' | 'fr' | 'it' | 'es' | 'pt' | 'nl' | 'pl' | 'tr' oder null (zu kurz / nicht eindeutig). */
export function detectLang(text) {
  const words = String(text || '').toLowerCase().normalize('NFC').match(/[\p{L}']+/gu) || [];
  if (words.length < 4) return null;
  const score = {};
  for (const [k, set] of Object.entries(SETS)) score[k] = words.reduce((n, w) => n + (set.has(w) ? 1 : 0), 0);
  for (const [k, re] of Object.entries(CHARS)) if (re.test(text.toLowerCase())) score[k] += 1.5;
  const [[best, a], [, b]] = Object.entries(score).sort((x, y) => y[1] - x[1]);
  return a >= 2 && a >= b * 1.5 + 0.5 ? best : null;
}

// Gespräch beenden (Gesprächsmodus) – in allen 9 Sprachen
// Nur wenn die ganze Äußerung ein Stoppwort ist (optional mit „CARVIS“/„danke“) – „Fine-tune …“ oder „das Ende des Films“ beenden nichts.
export const STOP_RE = /^(?:(?:carvis|cc|ok|okay|tamam)[\s,]+)?(stopp?|ende|tschüss|danke,? das war'?s|gespräch beenden|that'?s all|goodbye|bye|end conversation|arrête|au revoir|fin|basta|ciao|fine|para|adiós|termina|pare|adeus|tchau|tot ziens|klaar|koniec|do widzenia|wystarczy|dur|yeter|güle güle|görüşürüz|sohbeti bitir)(?:[\s,]+(?:carvis|danke|thanks|merci|grazie|gracias|obrigado|obrigada|bedankt|dzięki|teşekkürler|sağ ol))?[\s.!]*$/i;
