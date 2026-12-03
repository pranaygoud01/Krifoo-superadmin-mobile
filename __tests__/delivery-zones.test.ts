import { classifyPostcode, describePostcode, smartSplitPostcodes, splitPostcodeText } from '../services/delivery-zones.service';

// Must stay in line with the backend rules (OD_Mobile_Backend/src/utils/deliveryZones.js)
describe('delivery zone postcode helpers', () => {
  it('labels full postcodes, districts and areas, and rejects non-UK forms', () => {
    expect(classifyPostcode(' cb1 2ad ')).toEqual({ code: 'CB12AD', type: 'FULL', display: 'CB1 2AD' });
    expect(classifyPostcode('sw1a').type).toBe('DISTRICT');
    expect(classifyPostcode('CB').type).toBe('AREA');
    expect(classifyPostcode('XX').type).toBe('INVALID');
    expect(classifyPostcode('12345').type).toBe('INVALID');
  });

  it('splits pasted text and CSV, skipping a header row and quotes', () => {
    expect(splitPostcodeText('Postcode\n"CB1"\nCB2 3AA, CB4;\tCB5\n\n')).toEqual(['CB1', 'CB2 3AA', 'CB4', 'CB5']);
  });

  it('one box takes a single postcode or a list separated by commas, lines or spaces', () => {
    expect(smartSplitPostcodes('cb2 3aa')).toEqual(['cb2 3aa']);
    expect(smartSplitPostcodes('CB1 CB2 3AA cb4')).toEqual(['CB1', 'CB2 3AA', 'cb4']);
    expect(smartSplitPostcodes('Postcode\nCB1, CB2 3AA\nCB4')).toEqual(['CB1', 'CB2 3AA', 'CB4']);
    // "CB" followed by "1AA" is not a postcode, so they stay separate
    expect(smartSplitPostcodes('CB 1AA')).toEqual(['CB', '1AA']);
  });

  it('explains each entry in plain words', () => {
    expect(describePostcode(classifyPostcode('CB2 3AA')).short).toBe('One postcode');
    expect(describePostcode(classifyPostcode('CB1')).long).toBe('Every CB1 postcode, e.g. CB1 1AA');
    expect(describePostcode(classifyPostcode('CB')).short).toBe('Whole area');
    expect(describePostcode(classifyPostcode('XX')).short).toBe('Not valid');
  });
});
