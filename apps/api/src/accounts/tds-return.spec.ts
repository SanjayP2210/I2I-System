import {
  DEFAULT_TDS_RETURN, deducteeCode, deducteePan, deductorProblems, TDS_26Q_LAYOUT, tds26q, tds26qFields, tds26qLine, tds26qSection, Tds26qInput, Tds26qRecord, tds26qYears, TdsChallanRef,
  tdsQuarterWindow, tdsReturn, tdsReturnSettingsOf, TdsDeduction, TdsReturnRow,
} from '@erp/shared';

/**
 * The Form 26Q text file (packages/shared tds26q.ts): the record layout, the quarter, the deductor's details, the
 * file made from a quarter's deductions and challans, and what stops it. Invented sample data.
 */
const settings = tdsReturnSettingsOf({
  tan: 'AHMD01234B', pan: 'AAACS1234F', deductorType: 'K', address1: 'FLAT 1', address2: 'SAMPLE ROAD', city: 'AHMEDABAD', stateCode: '11', pin: '380001',
  email: 'tax@sample.test', stdCode: '079', phone: '26500000', personName: 'SAMPLE PERSON', personDesignation: 'DIRECTOR', personPan: 'ABCPS1234D', personMobile: '9000000000',
});
const challan = (over: Partial<TdsChallanRef> = {}): TdsChallanRef => ({
  id: 'c1', sectionCode: '194C', periodFrom: '2026-07-01', periodTo: '2026-07-31', challanNo: '00051', challanDate: '2026-08-05', bsrCode: '0510308', paidOn: '2026-08-05', tdsAmount: 30, interest: 1.5, fee: 0, ...over,
});
const row = (over: Partial<TdsReturnRow> = {}): TdsReturnRow => ({
  docType: 'BILL', docId: 'b1', docNo: 'PB/1', docDate: '2026-07-10', partyCode: 'V-1', partyName: 'Sample Transporter', pan: 'AAAPT1234C', sectionCode: '194C', ratePct: 1, base: 2000, tds: 20,
  challanId: 'c1', challanNo: '00051', challanDate: '2026-08-05', bsrCode: '0510308', paidOn: '2026-08-05', ...over,
});
const second = row({ docId: 'b2', docNo: 'PB/2', docDate: '2026-07-25', partyCode: 'V-2', partyName: 'Sample Contractor Co', pan: 'AAACC1234D', base: 1000, tds: 10 });
const input = (over: Partial<Tds26qInput> = {}): Tds26qInput => ({
  settings, companyName: 'Sample Works Pvt Ltd', fyStart: '2026-04-01', quarter: 'Q2', createdOn: '2026-10-20', rows: [row(), second], challans: [challan()], ...over,
});
const recordsOf = (text: string) => { const l = text.split('\r\n'); expect(l.pop()).toBe(''); return l; };

describe('Form 26Q file', () => {
  describe('the layout', () => {
    it('names every field of every record once, so a position is changed in one table', () => {
      for (const [type, names] of Object.entries(TDS_26Q_LAYOUT)) {
        expect([type, new Set(names).size]).toEqual([type, names.length]);
        expect(names.slice(0, 2)).toEqual(['Line Number', 'Record Type']);
      }
    });
    it('writes a record from values by name, caret-separated, with no caret or line break inside a value; an unknown name is a mistake', () => {
      const line = tds26qLine('DD', { 'Line Number': 4, 'Record Type': 'DD', 'Deductee Name': 'A^B\nC ' });
      expect(line.split('^')).toHaveLength(TDS_26Q_LAYOUT.DD.length);
      expect(tds26qFields('DD', line)).toMatchObject({ 'Line Number': '4', 'Record Type': 'DD', 'Deductee Name': 'A B C', 'Deductee PAN': '' });
      expect(() => tds26qLine('FH', { Bogus: 1 })).toThrow(/Record FH has no field "Bogus"/);
    });
  });

  describe('quarters, years and codes', () => {
    it('a quarter is three months of the financial year, whatever month the year starts', () => {
      expect([1, 2, 3, 4].map((i) => tdsQuarterWindow('2026-04-01', `Q${i}` as 'Q1'))).toEqual([
        { from: '2026-04-01', to: '2026-06-30' }, { from: '2026-07-01', to: '2026-09-30' }, { from: '2026-10-01', to: '2026-12-31' }, { from: '2027-01-01', to: '2027-03-31' },
      ]);
      expect(tdsQuarterWindow('2027-04-01', 'Q4')).toEqual({ from: '2028-01-01', to: '2028-03-31' }); // a leap year's March
    });
    it('writes the financial and assessment year as six digits', () => {
      expect(tds26qYears('2026-04-01')).toEqual({ financialYear: '202627', assessmentYear: '202728' });
      expect(tds26qYears('2099-04-01')).toEqual({ financialYear: '209900', assessmentYear: '210001' });
    });
    it('writes the section as three characters: the last three of the section', () => {
      expect(['194C', '194J', '194IA', '194BB', '193', '194', '192A', ' 194c '].map(tds26qSection)).toEqual(['94C', '94J', '4IA', '4BB', '193', '194', '92A', '94C']);
      expect(['abc', '1945', '', '94C', '294C'].map(tds26qSection)).toEqual([null, null, null, null, null]);
    });
    it('takes the PAN as it is, or the word for none or an invalid one; the fourth letter says company', () => {
      expect([deducteePan('aaapt1234c'), deducteePan(null), deducteePan('  '), deducteePan('ABC')]).toEqual(['AAAPT1234C', 'PANNOTAVBL', 'PANNOTAVBL', 'PANINVALID']);
      expect([deducteeCode('AAACC1234D'), deducteeCode('AAAPT1234C'), deducteeCode(null), deducteeCode('ABC')]).toEqual(['1', '2', '2', '2']);
    });
  });

  describe('the deductor', () => {
    it('is asked for what the file needs, once, in words that say where to give it', () => {
      const missing = deductorProblems(DEFAULT_TDS_RETURN);
      expect(missing).toHaveLength(10);
      expect(missing[0]).toBe('Settings, TDS return: give the TAN of the deductor');
      expect(deductorProblems(settings)).toEqual([]);
    });
    it('refuses a detail in the wrong shape', () => {
      const bad = deductorProblems({ ...settings, tan: 'BAD', pan: '123', personPan: 'X', pin: '12', stateCode: 'A', deductorType: 'Z', email: 'x' });
      expect(bad).toHaveLength(7);
      expect(bad.join(' ')).toMatch(/TAN is 4 letters.*PAN is 5 letters.*deductor type.*two digits.*six digits.*email/s);
    });
  });

  describe('the file', () => {
    it('has a file header, a batch header, then each challan with the deductees whose tax it paid', () => {
      const r = tds26q(input());
      expect(r.problems).toEqual([]);
      expect(r.fileName).toBe('26Q_AHMD01234B_2026-27_Q2.txt');
      const lines = recordsOf(r.text!);
      expect(lines.map((l) => l.split('^').slice(0, 2).join(' '))).toEqual(['1 FH', '2 BH', '3 CD', '4 DD', '5 DD']);
      for (const l of lines) expect(l.split('^')).toHaveLength(TDS_26Q_LAYOUT[l.split('^')[1] as Tds26qRecord].length);
      const [fh, bh, cd, d1, d2] = [tds26qFields('FH', lines[0]), tds26qFields('BH', lines[1]), tds26qFields('CD', lines[2]), tds26qFields('DD', lines[3]), tds26qFields('DD', lines[4])];
      expect(fh).toMatchObject({ 'File Type': 'NS1', 'Upload Type': 'R', 'File Creation Date': '20102026', 'Uploader Type': 'D', 'TAN of Deductor': 'AHMD01234B', 'Total Number of Batches': '1' });
      expect(bh).toMatchObject({
        'Batch Number': '1', 'Count of Challan Records': '1', 'Form Number': '26Q', 'TAN of Deductor': 'AHMD01234B', 'PAN of Deductor': 'AAACS1234F', 'Financial Year': '202627', 'Assessment Year': '202728',
        Period: 'Q2', 'Name of Deductor': 'Sample Works Pvt Ltd', 'Deductor Address 1': 'FLAT 1', 'Deductor Address 5': 'AHMEDABAD', 'Deductor State': '11', 'Deductor PIN': '380001', 'Deductor Type': 'K',
        'Responsible Person Name': 'SAMPLE PERSON', 'Responsible Person PAN': 'ABCPS1234D', 'Total Deposit Amount as per Challan': '31.50', 'Unmatched Challan Count': '0',
      });
      expect(cd).toMatchObject({
        'Challan Record Number': '1', 'Count of Deductee Records': '2', 'NIL Challan Indicator': 'N', 'Bank Challan Number': '00051', 'Bank Branch Code (BSR)': '0510308',
        'Date of Bank Challan / Transfer Voucher': '05082026', Section: '94C', 'TDS Income Tax (as per Challan)': '30.00', 'Interest (as per Challan)': '1.50', 'Others (as per Challan)': '0.00',
        'Total Deposit Amount (as per Challan)': '31.50', 'Total Tax Deposited (as per Deductee Annexure)': '30.00', 'By Book Entry or Cash': 'N',
      });
      expect(d1).toMatchObject({
        'Challan Record Number': '1', 'Deductee Record Number': '1', Mode: 'O', 'Deductee Code': '2', 'Deductee PAN': 'AAAPT1234C', 'Deductee Reference Number': 'V-1', 'Deductee Name': 'Sample Transporter',
        'TDS Income Tax': '20.00', 'Total Income Tax Deducted at Source': '20.00', 'Total Tax Deposited': '20.00', 'Amount of Payment or Credit': '2000.00', 'Date of Payment or Credit': '10072026',
        'Date of Deduction': '10072026', 'Date of Deposit': '05082026', 'Rate at which Tax Deducted': '1.0000', 'Section Code': '94C',
      });
      expect(d2).toMatchObject({ 'Deductee Record Number': '2', 'Deductee Code': '1', 'Deductee PAN': 'AAACC1234D', 'Amount of Payment or Credit': '1000.00', 'Date of Deduction': '25072026', 'Total Income Tax Deducted at Source': '10.00' });
      expect(r.warnings).toEqual([]);
      expect(r.counts).toEqual({ challans: 1, deductees: 2 });
      expect(r.totals).toEqual({ deducted: 30, deposited: 31.5 });
    });

    it('a second challan is its own record with its own deductees, in date order; a deductee record counts through the batch', () => {
      const j = row({ docId: 'b3', docNo: 'PB/3', docDate: '2026-08-12', sectionCode: '194J', partyCode: 'V-3', partyName: 'Sample Consultant', pan: 'AAAPC1234E', ratePct: 10, base: 5000, tds: 500, challanId: 'c2', challanNo: '00077', challanDate: '2026-09-05' });
      const r = tds26q(input({ rows: [row(), second, j], challans: [challan(), challan({ id: 'c2', sectionCode: '194J', periodFrom: '2026-08-01', periodTo: '2026-08-31', challanNo: '00077', challanDate: '2026-09-05', tdsAmount: 500, interest: 0 })] }));
      expect(r.problems).toEqual([]);
      const lines = recordsOf(r.text!);
      expect(lines.map((l) => l.split('^')[1]).join(' ')).toBe('FH BH CD DD DD CD DD');
      expect(tds26qFields('BH', lines[1])).toMatchObject({ 'Count of Challan Records': '2', 'Total Deposit Amount as per Challan': '531.50' });
      expect(tds26qFields('CD', lines[5])).toMatchObject({ 'Challan Record Number': '2', 'Bank Challan Number': '00077', Section: '94J', 'Count of Deductee Records': '1' });
      expect(tds26qFields('DD', lines[6])).toMatchObject({ 'Challan Record Number': '2', 'Deductee Record Number': '3', 'Rate at which Tax Deducted': '10.0000', 'Section Code': '94J' });
    });

    it('says what a person should look at: a deductee with no PAN or an invalid one, text cut to the length the RPU takes', () => {
      const long = tds26q(input({ settings: { ...settings, address1: 'A VERY LONG FIRST ADDRESS LINE OF THE SAMPLE WORKS' }, rows: [row({ pan: null }), { ...second, pan: 'ABC' }] }));
      expect(long.problems).toEqual([]);
      const lines = recordsOf(long.text!);
      expect(tds26qFields('DD', lines[3])['Deductee PAN']).toBe('PANNOTAVBL');
      expect(tds26qFields('DD', lines[4])['Deductee PAN']).toBe('PANINVALID');
      expect(tds26qFields('BH', lines[1])['Deductor Address 1']).toBe('A VERY LONG FIRST ADDRESS');
      expect(long.warnings).toEqual(expect.arrayContaining([
        expect.stringMatching(/Sample Transporter \(V-1\) has no PAN/), expect.stringMatching(/Sample Contractor Co \(V-2\) has an invalid PAN/), 'Address line 1 is cut to 25 characters',
      ]));
    });

    it('is not made while a deduction is on no challan, a challan does not equal its deductions, a challan pays nothing, or the quarter has no TDS', () => {
      const unpaid = row({ challanId: null, challanNo: null, challanDate: null, bsrCode: null, paidOn: null });
      const a = tds26q(input({ rows: [row(), second, unpaid] }));
      expect(a.text).toBeNull();
      expect(a.problems.join(' ')).toMatch(/1 deduction is on no challan \(PB\/1 194C\)/);
      const b = tds26q(input({ challans: [challan({ tdsAmount: 25 })] }));
      expect(b.problems).toEqual(['Challan 00051 of 2026-08-05: it deposited 25.00 and the deductions on it are 30.00']);
      const c = tds26q(input({ challans: [challan(), challan({ id: 'c2', challanNo: '00052', sectionCode: '194J' })] }));
      expect(c.problems).toEqual(['Challan 00052 of 2026-08-05 (section 194J) pays no deduction of this quarter']);
      const d = tds26q(input({ rows: [], challans: [] }));
      expect(d.problems).toEqual(['No TDS was deducted in Q2 (july to september) in this branch: there is nothing to file']);
      const e = tds26q(input({ rows: [row({ sectionCode: 'XYZ' }), second] }));
      expect(e.problems.join(' ')).toMatch(/Section XYZ \(PB\/1\) is not a TDS section code of Form 26Q/);
      expect(tds26q(input({ settings: DEFAULT_TDS_RETURN })).problems).toHaveLength(10);
      expect([a, b, c, d, e].every((x) => x.text === null && x.counts.challans === 0)).toBe(true);
    });

    it('takes its deductions and challans from the return: each deduction on the challan of its section and period', () => {
      const bare = (r: TdsReturnRow): TdsDeduction => ({ docType: r.docType, docId: r.docId, docNo: r.docNo, docDate: r.docDate, partyCode: r.partyCode, partyName: r.partyName, pan: r.pan, sectionCode: r.sectionCode, ratePct: r.ratePct, base: r.base, tds: r.tds });
      const deductions = [row(), second, row({ docId: 'b4', docNo: 'PB/4', docDate: '2026-09-02' })].map(bare);
      const challans = [challan({ id: 'c1', tdsAmount: 40 })];
      const made = tdsReturn(deductions, challans);
      expect(made.rows.map((r) => r.challanId)).toEqual(['c1', 'c1', null]); // the September deduction is outside the challan's July period
      expect(tds26q(input({ rows: made.rows, challans })).problems.join(' ')).toMatch(/1 deduction is on no challan \(PB\/4 194C\)/);
    });
  });
});
