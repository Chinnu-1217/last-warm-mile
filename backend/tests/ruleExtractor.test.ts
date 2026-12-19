import { describe, expect, it } from 'vitest';
import { extractPeople, extractPlace, extractWithRules } from '../src/domain/ruleExtractor.js';

describe('extractWithRules', () => {
  it('parses the canonical Hinglish example', () => {
    const r = extractWithRules('2 log station gate ke paas, kambal nahi hai');
    expect(r).toMatchObject({ people: 2, need: 'blanket', place_text: 'station gate', method: 'rules' });
  });

  it('parses English reports', () => {
    const r = extractWithRules('Three old men sleeping near the bus stand on MG Road, they need blankets urgently');
    expect(r.people).toBe(3);
    expect(r.need).toBe('blanket');
    expect(r.place_text).toBe('bus stand on mg road');
    expect(r.urgency_words).toContain('old');
  });

  it('detects Hindi number words and other needs', () => {
    expect(extractWithRules('teen bachche mandir ke saamne, bhookhe hain').need).toBe('food');
    expect(extractPeople('teen bachche mandir ke saamne')).toBe(3);
    expect(extractWithRules('ek buzurg bimar hai, dawai chahiye, flyover ke neeche').need).toBe('medicine');
  });

  it('assumes a family is 4 and a single unnumbered person is 1', () => {
    expect(extractPeople('a family sleeping outside the hospital')).toBe(4);
    expect(extractPeople('someone shivering at the metro exit')).toBe(1);
  });

  it('does not treat clock times as people counts', () => {
    expect(extractPeople('seen at 10 pm near the park, shivering')).toBe(1);
  });

  it('finds places with English prepositions and Hindi postpositions', () => {
    expect(extractPlace('2 log railway station ke paas')).toBe('railway station');
    expect(extractPlace('Someone sleeping outside City Hospital, no blanket')).toBe('city hospital');
    expect(extractPlace('cold night, need help')).toBeNull();
  });

  it('defaults to blanket for unknown needs (winter focus)', () => {
    expect(extractWithRules('2 people by the river').need).toBe('blanket');
  });

  it.each([
    ['3 log Varanasi Junction station ke bahar, thand bahut hai', 'varanasi junction station'],
    ['TEST REPORT, please ignore: 3 log Varanasi Junction station ke bahar, thand bahut hai', 'varanasi junction station'],
    ['2 bachche Cantt station ke andar so rahe hain', 'cantt station'],
    ['ek aadmi Assi ghat ke kinare, kambal chahiye', 'assi ghat'],
    ['4 log BHU gate ke aas paas', 'bhu gate'],
    ['do log Godowlia chowk ke nazdeek', 'godowlia chowk'],
    ['1 aurat Lanka market ke bagal mein baithi hai', 'lanka market'],
  ])('finds places with more Hindi postpositions: %s', (text, place) => {
    expect(extractWithRules(text).place_text).toBe(place);
  });
});

