import { describe, expect, it } from 'vitest';
import { romanizeReport } from '../src/domain/devanagari.js';
import { extractWithRules } from '../src/domain/ruleExtractor.js';

describe('Devanagari reports (voice transcripts, D-043)', () => {
  it('maps common words, digits and danda', () => {
    expect(romanizeReport('दो लोग स्टेशन के पास, कंबल नहीं है।')).toBe('do log station ke paas, kambal nahi hai.');
    expect(romanizeReport('३ बच्चे')).toBe('3 bachche');
    expect(romanizeReport('plain hinglish stays')).toBe('plain hinglish stays');
  });

  it('does not touch words that merely contain a known word', () => {
    expect(romanizeReport('दोस्त')).toBe('दोस्त'); // "friend", not "do"
    expect(romanizeReport('परिवारों')).toBe('परिवारों');
  });

  const cases: Array<[string, { people: number; need: string; place: string | null }]> = [
    ['दो लोग स्टेशन के पास हैं, कंबल नहीं है', { people: 2, need: 'blanket', place: 'station' }],
    ['दशाश्वमेध घाट के पास तीन बच्चे, बहुत ठंड है', { people: 3, need: 'blanket', place: 'दशाश्वमेध ghat' }],
    ['अस्सी घाट पर चार लोग भूखे हैं, खाना चाहिए', { people: 4, need: 'food', place: 'अस्सी ghat' }],
    ['एक बुजुर्ग को बुखार है, मंदिर के बाहर, दवाई चाहिए', { people: 1, need: 'medicine', place: 'mandir' }],
    ['5 लोग पुल के नीचे सो रहे हैं', { people: 5, need: 'blanket', place: 'pul' }],
  ];
  for (const [text, want] of cases) {
    it(text, () => {
      const r = extractWithRules(text);
      expect({ people: r.people, need: r.need, place: r.place_text }).toEqual(want);
    });
  }

  it('picks up urgency words', () => {
    expect(extractWithRules('एक बच्चा कांप रहा है, तुरंत कंबल चाहिए').urgency_words).toEqual(expect.arrayContaining(['turant', 'kaanp', 'bachcha']));
  });
});
