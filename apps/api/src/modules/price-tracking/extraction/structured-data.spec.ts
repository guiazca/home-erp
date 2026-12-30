import { describe, expect, it } from 'vitest';
import { extractProduct } from './structured-data';

const page = (head: string, body = '') => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;

const ldJson = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;

describe('extractProduct', () => {
  it('reads a schema.org Product with a single Offer', () => {
    const html = page(
      ldJson({
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: 'Auscultador',
        image: 'https://shop.example/img/a.jpg',
        offers: { '@type': 'Offer', price: '24.90', priceCurrency: 'eur', availability: 'https://schema.org/InStock' },
      }),
    );
    expect(extractProduct(html)).toEqual({
      name: 'Auscultador',
      imageUrl: 'https://shop.example/img/a.jpg',
      price: '24.9',
      currency: 'EUR',
      availability: 'IN_STOCK',
      source: 'json-ld',
    });
  });

  it('finds the Product inside @graph and a typed array', () => {
    const html = page(
      ldJson({
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': ['WebSite'], name: 'Loja' },
          {
            '@type': ['Product', 'ProductGroup'],
            name: 'Caneca',
            image: ['https://shop.example/c1.jpg', 'https://shop.example/c2.jpg'],
            offers: [{ '@type': 'Offer', price: 9, priceCurrency: 'EUR', availability: 'OutOfStock' }],
          },
        ],
      }),
    );
    const product = extractProduct(html);
    expect(product).toMatchObject({
      name: 'Caneca',
      imageUrl: 'https://shop.example/c1.jpg',
      price: '9',
      currency: 'EUR',
      availability: 'OUT_OF_STOCK',
    });
  });

  it('uses lowPrice from an AggregateOffer', () => {
    const html = page(
      ldJson({
        '@type': 'Product',
        name: 'Cabo',
        offers: { '@type': 'AggregateOffer', lowPrice: '3,50', highPrice: '9', priceCurrency: 'EUR' },
      }),
    );
    expect(extractProduct(html)).toMatchObject({ price: '3.5', currency: 'EUR' });
  });

  it('ignores invalid JSON-LD blocks and falls back to meta tags', () => {
    const html = page(
      '<script type="application/ld+json">{ invalid</script>' +
        '<meta property="og:title" content="Teclado">' +
        '<meta property="og:image" content="https://shop.example/t.jpg">' +
        '<meta property="product:price:amount" content="59.00">' +
        '<meta property="product:price:currency" content="EUR">' +
        '<meta property="og:availability" content="out of stock">',
    );
    expect(extractProduct(html)).toEqual({
      name: 'Teclado',
      imageUrl: 'https://shop.example/t.jpg',
      price: '59',
      currency: 'EUR',
      availability: 'OUT_OF_STOCK',
      source: 'meta',
    });
  });

  it('reports meta as the price source when JSON-LD has no price', () => {
    const html = page(
      ldJson({ '@type': 'Product', name: 'Sem preço no bloco', offers: { '@type': 'Offer' } }),
      '<meta property="product:price:amount" content="10.00"><meta property="product:price:currency" content="EUR">',
    );
    expect(extractProduct(html)).toMatchObject({ price: '10', source: 'meta' });
  });

  it('reads itemprop price when nothing structured exists', () => {
    const html = page('', '<span itemprop="price" content="12.00">12,00 €</span><meta itemprop="priceCurrency" content="EUR">');
    expect(extractProduct(html)).toMatchObject({ price: '12', currency: 'EUR', source: 'meta' });
  });

  it('returns no price rather than a guessed one', () => {
    const html = page(ldJson({ '@type': 'Product', name: 'Sem preço', offers: { '@type': 'Offer', price: 'consultar' } }));
    const product = extractProduct(html);
    expect(product?.price).toBeNull();
    expect(product?.name).toBe('Sem preço');
  });

  it('returns null when the page has no product data', () => {
    expect(extractProduct(page('<title>Notícias</title>', '<p>Olá</p>'))).toBeNull();
  });

  it('never pairs a price from one source with the currency of another', () => {
    const html = page(
      `<meta property="product:price:amount" content="59"><meta property="product:price:currency" content="USD">` +
        ldJson({
          '@type': 'Product',
          name: 'Cadeira',
          offers: { '@type': 'Offer', price: 'consultar', priceCurrency: 'EUR' },
        }),
    );
    const data = extractProduct(html, 'https://shop.example.eu/produto/1');
    expect(data?.price).toBe('59');
    expect(data?.currency).toBe('USD');
  });

  it('drops an image that is not an http(s) URL, such as a data: URI', () => {
    const html = page(
      ldJson({
        '@type': 'Product',
        name: 'Lampada',
        image: 'data:image/svg+xml;base64,PHN2Zz4=',
        offers: { price: '10', priceCurrency: 'EUR' },
      }),
    );
    expect(extractProduct(html, 'https://shop.example.eu/produto/1')?.imageUrl).toBeNull();
  });

  it('resolves a relative image against the page URL', () => {
    const html = page(ldJson({ '@type': 'Product', name: 'Lampada', image: '/img/a.jpg', offers: { price: '10', priceCurrency: 'EUR' } }));
    expect(extractProduct(html, 'https://shop.example.eu/produto/1')?.imageUrl).toBe('https://shop.example.eu/img/a.jpg');
  });
});

describe('extractProduct with real shop shapes and hostile pages', () => {
  const ld = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
  const offer = { price: '5.00', priceCurrency: 'EUR' };

  it.each(['<', '<a', '<a a="', '<script ', '<script type="application/ld+json">'])(
    'reads 1 MB of repeated %j without holding the process',
    (unit) => {
      const started = performance.now();
      extractProduct(unit.repeat(Math.ceil(1_000_000 / unit.length)));
      expect(performance.now() - started).toBeLessThan(1500);
    },
  );

  it.each([
    ['a type written as a full address', { '@type': 'https://schema.org/Product', name: 'X', offers: offer }],
    ['the price on the variants', { '@type': 'ProductGroup', name: 'X', hasVariant: [{ '@type': 'Product', offers: offer }] }],
    ['the price in priceSpecification', { '@type': 'Product', name: 'X', offers: { priceSpecification: offer } }],
    ['the product as mainEntity', { '@type': 'WebPage', mainEntity: { '@type': 'Product', name: 'X', offers: offer } }],
  ])('finds %s', (_, data) => {
    expect(extractProduct(ld(data))).toMatchObject({ price: '5', currency: 'EUR' });
  });

  it('takes a price of zero as no price', () => {
    const page = ld({ '@type': 'Product', name: 'X', offers: { price: '0.00', priceCurrency: 'EUR' } });
    expect(extractProduct(page)?.price).toBeNull();
    expect(extractProduct('<meta property="product:price:amount" content="0">')).toBeNull();
  });

  it('decodes character references of names and image addresses', () => {
    const page = '<meta property="og:title" content="Black &amp; Decker"><meta property="og:image" content="https://x.pt/a?b=1&amp;c=2">';
    expect(extractProduct(page)).toMatchObject({ name: 'Black & Decker', imageUrl: 'https://x.pt/a?b=1&c=2' });
  });
});
