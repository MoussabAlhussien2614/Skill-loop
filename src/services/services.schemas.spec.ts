import {
  createServiceSchema,
  myServicesSchema,
  searchServicesSchema,
  serviceStatusSchema,
  updateServiceSchema,
} from './services.schemas.js';

const CATEGORY = '5e0c7a10-0000-4000-8000-000000000001';

const session = {
  categoryId: CATEGORY,
  title: 'IELTS speaking practice',
  description: 'One hour of real IELTS speaking questions with feedback.',
  type: 'SESSION',
  durationMinutes: 60,
  level: 'INTERMEDIATE',
  mode: 'ONLINE',
  pricePoints: 100,
};

const deliverable = {
  categoryId: CATEGORY,
  title: 'Simple logo design',
  description: 'A clean logo in two colours, delivered as SVG and PNG.',
  type: 'DELIVERABLE',
  deliveryDays: 3,
  complexity: 'SIMPLE',
  pricePoints: 120,
};

/** The paths of the failed fields, as the error filter shows them in `details`. */
function failedFields(result: {
  success: boolean;
  error?: { issues: Array<{ path: PropertyKey[] }> };
}) {
  return result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
}

describe('createServiceSchema (OpenAPI CreateServiceRequest)', () => {
  it('accepts a session and a deliverable', () => {
    expect(createServiceSchema.safeParse(session).success).toBe(true);
    expect(createServiceSchema.safeParse(deliverable).success).toBe(true);
  });

  it('trims the texts', () => {
    const parsed = createServiceSchema.parse({
      ...session,
      title: '  IELTS speaking practice ',
    });
    expect(parsed.title).toBe('IELTS speaking practice');
  });

  it('requires the fields of the chosen type (SRV-02)', () => {
    const { level: _level, ...noLevel } = session;
    const { complexity: _complexity, ...noComplexity } = deliverable;
    expect(failedFields(createServiceSchema.safeParse(noLevel))).toEqual([
      'level',
    ]);
    expect(failedFields(createServiceSchema.safeParse(noComplexity))).toEqual([
      'complexity',
    ]);
  });

  it('refuses the fields of the other type by name, but takes null as empty', () => {
    expect(
      failedFields(
        createServiceSchema.safeParse({ ...session, deliveryDays: 3 }),
      ),
    ).toEqual(['deliveryDays']);
    expect(
      failedFields(
        createServiceSchema.safeParse({ ...deliverable, level: 'EXPERT' }),
      ),
    ).toEqual(['level']);
    expect(
      createServiceSchema.safeParse({
        ...session,
        deliveryDays: null,
        complexity: null,
      }).success,
    ).toBe(true);
  });

  it('refuses unknown fields and an unknown type', () => {
    expect(
      createServiceSchema.safeParse({ ...session, status: 'PAUSED' }).success,
    ).toBe(false);
    expect(
      createServiceSchema.safeParse({ ...session, type: 'COURSE' }).success,
    ).toBe(false);
  });

  it('checks lengths and ranges from SRS 7.2', () => {
    expect(
      failedFields(createServiceSchema.safeParse({ ...session, title: 'Hi' })),
    ).toEqual(['title']);
    expect(
      failedFields(
        createServiceSchema.safeParse({ ...session, description: 'short' }),
      ),
    ).toEqual(['description']);
    expect(
      failedFields(
        createServiceSchema.safeParse({ ...session, customCategoryName: 'x' }),
      ),
    ).toEqual(['customCategoryName']);
    expect(
      failedFields(
        createServiceSchema.safeParse({ ...deliverable, deliveryDays: 31 }),
      ),
    ).toEqual(['deliveryDays']);
    expect(
      failedFields(
        createServiceSchema.safeParse({ ...session, pricePoints: 99.5 }),
      ),
    ).toEqual(['pricePoints']);
    expect(
      failedFields(
        createServiceSchema.safeParse({ ...session, pricePoints: 0 }),
      ),
    ).toEqual(['pricePoints']);
  });
});

describe('updateServiceSchema (OpenAPI UpdateServiceRequest)', () => {
  it('takes any subset of fields, including none', () => {
    expect(updateServiceSchema.safeParse({}).success).toBe(true);
    expect(updateServiceSchema.safeParse({ pricePoints: 110 }).success).toBe(
      true,
    );
  });

  it('refuses a type change (SRV-05) and unknown fields', () => {
    expect(
      failedFields(updateServiceSchema.safeParse({ type: 'DELIVERABLE' })),
    ).toEqual(['type']);
    expect(updateServiceSchema.safeParse({ status: 'ARCHIVED' }).success).toBe(
      false,
    );
  });
});

describe('serviceStatusSchema', () => {
  it('takes one of the three statuses', () => {
    expect(serviceStatusSchema.safeParse({ status: 'PAUSED' }).success).toBe(
      true,
    );
    expect(serviceStatusSchema.safeParse({ status: 'DELETED' }).success).toBe(
      false,
    );
    expect(serviceStatusSchema.safeParse({}).success).toBe(false);
  });
});

describe('searchServicesSchema (SRS 8.2)', () => {
  it('defaults to the best rated, first page of 20', () => {
    expect(searchServicesSchema.parse({})).toEqual({
      sort: 'rating',
      page: 1,
      pageSize: 20,
    });
  });

  it('reads numbers from the query string and drops an empty q', () => {
    expect(
      searchServicesSchema.parse({
        q: '  ',
        minPrice: '80',
        maxPrice: '200',
        page: '2',
      }),
    ).toEqual({
      sort: 'rating',
      page: 2,
      pageSize: 20,
      minPrice: 80,
      maxPrice: 200,
    });
  });

  it('refuses minPrice above maxPrice, negative prices and a page size over 50', () => {
    expect(
      failedFields(
        searchServicesSchema.safeParse({ minPrice: '300', maxPrice: '100' }),
      ),
    ).toEqual(['maxPrice']);
    expect(searchServicesSchema.safeParse({ minPrice: '-1' }).success).toBe(
      false,
    );
    expect(searchServicesSchema.safeParse({ pageSize: '51' }).success).toBe(
      false,
    );
    expect(searchServicesSchema.safeParse({ sort: 'cheapest' }).success).toBe(
      false,
    );
  });
});

describe('myServicesSchema', () => {
  it('takes an optional status filter', () => {
    expect(myServicesSchema.parse({ status: 'PAUSED' })).toMatchObject({
      status: 'PAUSED',
    });
    expect(myServicesSchema.safeParse({ status: 'GONE' }).success).toBe(false);
  });
});
