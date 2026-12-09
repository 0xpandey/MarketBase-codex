import { describe, expect, it } from 'vitest';
import {
  findImportCycles,
  inspectModuleImport,
  parseImports,
  resolveRelativeImport,
} from './boundaries.js';

describe('Modular Monolith boundary rules', () => {
  it('parses static imports and re-exports', () => {
    expect(parseImports("import x from './x.js'; export { y } from '../y.js';")).toEqual([
      './x.js',
      '../y.js',
    ]);
  });

  it('allows cross-module access through a public entry point only', () => {
    expect(
      inspectModuleImport(
        'apps/api/src/modules/leads/application/createLead.js',
        'apps/api/src/modules/companies/index.js',
      ),
    ).toBeNull();
    expect(
      inspectModuleImport(
        'apps/api/src/modules/leads/application/createLead.js',
        'apps/api/src/modules/companies/infrastructure/companyModel.js',
      ),
    ).toMatch(/index\.js/);
  });

  it('prevents domain code from depending on infrastructure', () => {
    expect(
      inspectModuleImport(
        'apps/api/src/modules/companies/domain/company.js',
        'apps/api/src/modules/companies/infrastructure/companyModel.js',
      ),
    ).toMatch(/domain must not depend on infrastructure/);
    expect(
      inspectModuleImport('apps/api/src/modules/companies/domain/company.js', null, 'mongoose'),
    ).toMatch(/must not depend directly on package/);
  });

  it('allows module infrastructure to use the shared database connection adapter', () => {
    expect(
      inspectModuleImport(
        'apps/api/src/modules/identity/infrastructure/bootstrapAdmin.js',
        'apps/api/src/infrastructure/database/connection.js',
        '../../../infrastructure/database/connection.js',
      ),
    ).toBeNull();
    expect(
      inspectModuleImport(
        'apps/api/src/modules/identity/infrastructure/runtime.js',
        'apps/api/src/infrastructure/database/transactions.js',
        '../../../infrastructure/database/transactions.js',
      ),
    ).toBeNull();
    expect(
      inspectModuleImport(
        'apps/api/src/modules/identity/infrastructure/bootstrapAdmin.js',
        'apps/api/src/modules/companies/infrastructure/companyModel.js',
        '../../companies/infrastructure/companyModel.js',
      ),
    ).toMatch(/index\.js/);
  });

  it('allows a public module entry to expose its application interface', () => {
    expect(
      inspectModuleImport(
        'apps/api/src/modules/companies/index.js',
        'apps/api/src/modules/companies/application/queries.js',
        './application/queries.js',
      ),
    ).toBeNull();
  });

  it('allows only the Identity runtime composition through its public entry point', () => {
    expect(
      inspectModuleImport(
        'apps/api/src/modules/identity/index.js',
        'apps/api/src/modules/identity/infrastructure/runtime.js',
        './infrastructure/runtime.js',
      ),
    ).toBeNull();
    expect(
      inspectModuleImport(
        'apps/api/src/modules/identity/index.js',
        'apps/api/src/modules/identity/infrastructure/user.model.js',
        './infrastructure/user.model.js',
      ),
    ).toMatch(/public must not depend on infrastructure/);
  });

  it('allows implemented modules to expose their own runtime while retaining boundary denials', () => {
    for (const moduleName of ['contacts', 'leads', 'activities', 'campaigns', 'demoEnquiries']) {
      expect(
        inspectModuleImport(
          `apps/api/src/modules/${moduleName}/index.js`,
          `apps/api/src/modules/${moduleName}/infrastructure/runtime.js`,
          './infrastructure/runtime.js',
        ),
      ).toBeNull();
      if (['contacts', 'leads'].includes(moduleName)) {
        expect(
          inspectModuleImport(
            `apps/api/src/modules/${moduleName}/index.js`,
            `apps/api/src/modules/${moduleName}/infrastructure/${moduleName.slice(0, -1)}.model.js`,
            './infrastructure/model.js',
          ),
        ).toMatch(/public must not depend on infrastructure/);
      }
      expect(
        inspectModuleImport(
          `apps/api/src/modules/${moduleName}/application/service.js`,
          `apps/api/src/modules/${moduleName}/infrastructure/runtime.js`,
          './infrastructure/runtime.js',
        ),
      ).toMatch(/application must not depend on infrastructure/);
      expect(
        inspectModuleImport(`apps/api/src/modules/${moduleName}/domain/rules.js`, null, 'mongoose'),
      ).toMatch(/must not depend directly on package/);
    }
    expect(
      inspectModuleImport(
        'apps/api/src/modules/contacts/index.js',
        'apps/api/src/modules/leads/infrastructure/runtime.js',
        '../../leads/infrastructure/runtime.js',
      ),
    ).toMatch(/index\.js/);
  });

  it('resolves local imports and reports cycles', () => {
    const files = new Set(['src/a.js', 'src/b.js']);
    expect(resolveRelativeImport('src/a.js', './b.js', files)).toBe('src/b.js');
    expect(
      findImportCycles(
        new Map([
          ['src/a.js', ['src/b.js']],
          ['src/b.js', ['src/a.js']],
        ]),
      ),
    ).toHaveLength(1);
  });
});
