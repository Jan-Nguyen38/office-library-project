import DOMPurify from 'isomorphic-dompurify';

// Last line of defence before dangerouslySetInnerHTML. The backend already sanitizes documents,
// but template HTML and older documents also pass through here. Works in server and client components.
export const sanitizeHtml = (html: string) =>
  DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'form', 'input', 'button', 'iframe', 'object', 'embed'],
    FORBID_ATTR: ['srcset'],
  });
