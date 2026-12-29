import { describe, it } from '@jest/globals';
import { generateTsModels } from '../index.ts';
import { createDirectory, ValidateFiles } from './app.spec.ts';
import { IGeneratorOptions } from '../models/generator-options.ts';

const nestedArrayGenerationOptionsFactory = (): IGeneratorOptions => ({
  openApiJsonFileName: '../src/open-api-spec-docs/nested-array-test-object.json',
  outputPath: './jest_output/nested-array/',
  genAngularFormGroups: true,
});

describe('File Based - Full Integration Tests', () => {
  describe('Nested Array Test', () => {
    const options = nestedArrayGenerationOptionsFactory();
    it('should generate files', async () => {
      createDirectory(options.outputPath);

      await generateTsModels(options);
      ValidateFiles(options);
    });
  });
});
