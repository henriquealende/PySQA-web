/**
 * Privacy policy (#379): the text is in `pages/Docs/PrivacyDoc.tsx` (PT) and `PrivacyDocEn.tsx` (EN), at `/docs/privacidade`.
 *
 * A change in what is stored, sent or shared goes into both texts, and `PRIVACY_VERSION` goes up: it is the version a person accepts
 * (the accounts record it with the date). The page shows itself as a draft while the controller or the contact is empty.
 */
export const PRIVACY_VERSION = '2026-12-31.3'
export const PRIVACY_PATH = '/docs/privacidade'

/** Who answers for the personal data (the data controller). */
export const PRIVACY_CONTROLLER: string = 'Henrique Alende da Silveira'
/** The address for requests about personal data. */
export const PRIVACY_EMAIL: string = 'contato@pysqa.com'

export const PRIVACY_IS_DRAFT = !PRIVACY_CONTROLLER || !PRIVACY_EMAIL
