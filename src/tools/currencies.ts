/**
 * The currencies a flat can keep its books in. Copy of the lists in the app's registry,
 * apps/web/src/core/validators/currencies.ts in the manawg repository: change them together.
 * They are grouped by the decimal places of the smallest unit, which is what amountCents counts.
 */
export const WITHOUT_DECIMALS = `AFN ALL BIF CLP COP DJF GNF HUF IDR IQD IRR ISK JPY KMF KPW KRW LAK LBP
MGA MMK PKR PYG RWF SOS SYP UGX VND VUV XAF XOF XPF YER`;

const TWO_DECIMALS = `AED AMD AOA ARS AUD AWG AZN BAM BBD BDT BMD BND BOB BRL BSD BTN BWP BYN BZD
CAD CDF CHF CNY CRC CUP CVE CZK DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GTQ GYD
HKD HNL HTG ILS INR JMD KES KGS KHR KYD KZT LKR LRD LSL MAD MDL MKD MNT MOP MRU MUR MVR MWK MXN
MYR MZN NAD NGN NIO NOK NPR NZD PAB PEN PGK PHP PLN QAR RON RSD RUB SAR SBD SCR SDG SEK SGD SHP
SLE SRD SSP STN SZL THB TJS TMT TOP TRY TTD TWD TZS UAH USD UYU UZS VES WST XCD XCG ZAR ZMW ZWG`;

export const THREE_DECIMALS = 'BHD JOD KWD LYD OMR TND';

export const SUPPORTED_CURRENCIES: readonly string[] =
  `${WITHOUT_DECIMALS} ${TWO_DECIMALS} ${THREE_DECIMALS}`.split(/\s+/);
