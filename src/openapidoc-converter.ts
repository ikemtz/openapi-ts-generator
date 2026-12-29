/* eslint-disable @typescript-eslint/no-unnecessary-type-conversion */
/* eslint-disable @typescript-eslint/restrict-template-expressions */
/* eslint-disable @typescript-eslint/no-unnecessary-condition */
import pluralize from 'pluralize';
import * as lodash from 'lodash-es';
import { OpenAPIObject, ReferenceObject, SchemaObject } from 'openapi3-ts/oas31';

import { defaultFilter, IGeneratorOptions } from './models/generator-options.ts';
import { SchemaWrapperInfo } from './models/schema-info.ts';
import { IImportType, IPath, ITemplateData } from './models/template-data.ts';
import { IEntity } from './models/entity.ts';
import { IReferenceProperty } from './models/reference-property.ts';
import { IValueProperty } from './models/value-property.ts';
import { IEnumValue } from './models/enum-value.ts';

export class OpenApiDocConverter {
  public readonly endAlphaNumRegex = /[A-z0-9]*$/s;
  public readonly startNumberregex = /^\d*/;
  constructor(
    private readonly options: IGeneratorOptions,
    private readonly apiDocument: OpenAPIObject,
  ) { }

  public convertDocument(): ITemplateData {
    const entities = this.convertEntities();
    const paths = this.convertPaths();
    return { entities, paths };
  }
  public convertPaths(): IPath[] {
    const paths: IPath[] = [];
    for (const key in this.apiDocument.paths) {
      const path = this.apiDocument.paths[key];
      let tagLookup = path.get || path.post || path.put;
      tagLookup = tagLookup || path.delete || path.patch;
      const tag: string = (tagLookup?.tags || ['unknown_endpoint'])[0];

      paths.push({
        tag: lodash.snakeCase(tag),
        endpoint: this.options.pathUrlFormattingCallBack ? this.options.pathUrlFormattingCallBack(key) : key,
      });
    }
    return paths;
  }

  public convertEntities(): IEntity[] {
    const entities: IEntity[] = [];
    for (const schemaName in this.apiDocument.components?.schemas) {
      if (this.apiDocument.components.schemas[schemaName]) {
        const schemaWrapperInfo = new SchemaWrapperInfo(this.apiDocument.components?.schemas[schemaName] as SchemaObject);
        if (schemaWrapperInfo.componentSchemaObject.enum) {
          this.buildSchemaWrapperInfoForEnum(schemaWrapperInfo);
        } else {
          this.buildSchemaWrapperInfo(schemaName, schemaWrapperInfo);
        }
        schemaWrapperInfo.updateReferenceProperties(this.options);
        const entity: IEntity = {
          isEnum: schemaWrapperInfo.isEnum,
          isCharEnum: schemaWrapperInfo.isCharEnum || false,
          enumValues: schemaWrapperInfo.enumValues.map((t) =>
            typeof t === 'string' || t instanceof String
              ? t
              : {
                ...t,
                key: schemaWrapperInfo.isCharEnum ? t.key : +(t.key as number),
              },
          ),
          name: schemaName,
          kebabCasedName: lodash.kebabCase(schemaName),
          singularName: pluralize.singular(schemaName),
          camelSingularName: lodash.camelCase(pluralize.singular(schemaName)),
          description: schemaWrapperInfo.description,
          referenceProperties: schemaWrapperInfo.referenceProperties,
          valueProperties: schemaWrapperInfo.valueProperties.filter(this.options.valuePropertyTypeFilterCallBack || defaultFilter),
          importTypes: this.getImportTypes(schemaName, schemaWrapperInfo),
        };
        entities.push(entity);
      }
    }
    return entities.filter(this.options.typeFilterCallBack || defaultFilter);
  }

  public buildSchemaWrapperInfoForEnum(schemaWrapperInfo: SchemaWrapperInfo): void {
    schemaWrapperInfo.isEnum = true;
    let enumValues: IEnumValue[] = [
      ...(schemaWrapperInfo.componentSchemaObject.enum || []).map((x: string) => {
        const key = this.startNumberregex.exec(x)?.at(0);
        const name = this.endAlphaNumRegex.exec(x)?.at(0) ?? '';
        return {
          key: key ? +key : 0,
          name,
          titleName: lodash.startCase(name),
          snakeCaseName: lodash.snakeCase(name).toUpperCase(),
        };
      }),
    ];
    schemaWrapperInfo.isCharEnum =
      enumValues.length > 0 &&
      enumValues
        .filter((enumVal): enumVal is IEnumValue => typeof enumVal !== 'string' && typeof enumVal.key === 'number')
        .map((enumVal: IEnumValue) => enumVal.key as number)
        .every((val: number) => val >= 65 && val <= 90); // A-Z ASCII range
    if (schemaWrapperInfo.isCharEnum) {
      enumValues = enumValues.map((enumvalue) => ({
        ...enumvalue,
        key: String.fromCharCode(enumvalue.key as number),
      }));
    }
    schemaWrapperInfo.enumValues.push(...enumValues);
  }

  public buildSchemaWrapperInfo(parentTypeName: string, schemaWrapperInfo: SchemaWrapperInfo): void {
    for (const propertyName in schemaWrapperInfo.componentSchemaObject.properties) {
      if (
        (schemaWrapperInfo.propertySchemaObject = schemaWrapperInfo.componentSchemaObject.properties[propertyName] as SchemaObject).type && // NOSONAR
        schemaWrapperInfo.propertySchemaObject.type !== 'array'
      ) {
        schemaWrapperInfo.valueProperties.push(this.convertSchemaObjectToPropertyType(parentTypeName, propertyName, schemaWrapperInfo));
      } else {
        schemaWrapperInfo.propertyReferenceObject = schemaWrapperInfo.componentSchemaObject.properties[propertyName] as ReferenceObject;
        if (schemaWrapperInfo.propertyReferenceObject.$ref) {
          schemaWrapperInfo.referenceProperties.push(
            this.convertReferenceObjectToPropertyType(parentTypeName, propertyName, schemaWrapperInfo),
          );
        } else if (schemaWrapperInfo.propertySchemaObject.type === 'array' && schemaWrapperInfo.propertySchemaObject.items) {
          this.convertArray(parentTypeName, propertyName, schemaWrapperInfo);
        }
      }
    }
  }

  public convertArray(parentTypeName: string, propertyName: string, schemaWrapperInfo: SchemaWrapperInfo): void {
    const arraySchemaObject = schemaWrapperInfo.propertySchemaObject.items as SchemaObject;
    if (arraySchemaObject.type || !arraySchemaObject.$ref) {
      schemaWrapperInfo.valueProperties.push(this.convertArrayObjectToValuePropertyType(parentTypeName, propertyName, schemaWrapperInfo));
    } else {
      schemaWrapperInfo.propertyReferenceObject = schemaWrapperInfo.propertySchemaObject.items as ReferenceObject;
      schemaWrapperInfo.referenceProperties.push(
        this.convertArrayObjectToReferencePropertyType(parentTypeName, propertyName, schemaWrapperInfo),
      );
    }
  }

  public convertSchemaObjectToPropertyType(
    parentTypeName: string,
    propertyName: string,
    schemaWrapperInfo: SchemaWrapperInfo,
  ): IValueProperty {
    const required = this.getIsRequired(propertyName, schemaWrapperInfo);
    const validatorCount = this.getValidatorCount(propertyName, schemaWrapperInfo);
    const initialValue = this.options.genAngularFormGroupsWithDefaultValues
      ? this.getInitialValue(propertyName, schemaWrapperInfo)
      : 'undefined';
    const initialTestValue = this.getInitialTestValue(parentTypeName, propertyName, schemaWrapperInfo);
    return {
      required,
      name: propertyName,
      initialValue,
      initialTestValue,
      isArray: false,
      snakeCaseName: lodash.snakeCase(propertyName).toUpperCase(),
      typeScriptType: this.getPropertyTypeScriptType(schemaWrapperInfo),
      maxLength: schemaWrapperInfo.propertySchemaObject.maxLength,
      minLength: schemaWrapperInfo.propertySchemaObject.minLength,
      maximum: schemaWrapperInfo.propertySchemaObject.maximum,
      minimum: schemaWrapperInfo.propertySchemaObject.minimum,
      email: schemaWrapperInfo.propertySchemaObject.format?.toLowerCase() === 'email',
      uri: schemaWrapperInfo.propertySchemaObject.format?.toLowerCase() === 'uri',
      minItems: schemaWrapperInfo.propertySchemaObject.minItems,
      maxItems: schemaWrapperInfo.propertySchemaObject.maxItems,
      description: schemaWrapperInfo.propertySchemaObject.description,
      pattern: schemaWrapperInfo.propertySchemaObject.pattern,
      hasMultipleValidators: validatorCount > 1,
      hasValidators: validatorCount > 0,
    };
  }
  private convertValidator(validationValue: string | number | null | undefined): number {
    const exists = validationValue !== null && validationValue !== undefined;
    return +exists;
  }

  public convertArrayObjectToValuePropertyType(
    parentTypeName: string,
    propertyName: string,
    schemaWrapperInfo: SchemaWrapperInfo,
  ): IValueProperty {
    const required = this.getIsRequired(propertyName, schemaWrapperInfo);
    const validatorCount = this.getValidatorCount(propertyName, schemaWrapperInfo);
    const initialValue = this.options.genAngularFormGroupsWithDefaultValues
      ? this.getInitialValue(propertyName, schemaWrapperInfo)
      : 'undefined';
    const initialTestValue = this.getInitialTestValue(parentTypeName, propertyName, schemaWrapperInfo);
    return {
      required,
      typeScriptType: this.getPropertyTypeScriptType(schemaWrapperInfo),
      initialValue,
      initialTestValue,
      name: propertyName,
      email: false,
      uri: false,
      isArray: true,
      snakeCaseName: lodash.snakeCase(propertyName).toUpperCase(),
      minItems: schemaWrapperInfo.propertySchemaObject.minItems,
      maxItems: schemaWrapperInfo.propertySchemaObject.maxItems,
      hasMultipleValidators: validatorCount > 1,
      hasValidators: validatorCount > 0,
    };
  }
  getInitialValue(propertyName: string, schemaWrapperInfo: SchemaWrapperInfo): string {
    const typescriptType = this.getPropertyTypeScriptType(schemaWrapperInfo);
    const isRequired = this.getIsRequired(propertyName, schemaWrapperInfo);

    const refName: string = (schemaWrapperInfo?.componentSchemaObject?.properties?.[propertyName] as ReferenceObject).$ref;
    const refObject = this.apiDocument.components?.schemas?.[refName] as SchemaObject;
    const defaultValue = (schemaWrapperInfo.componentSchemaObject.default || refObject?.default || (refObject?.enum || [])[0]) as string;
    if (!isRequired) {
      return 'null';
    } else if (defaultValue && refObject.enum) {
      return `${schemaWrapperInfo.propertyReferenceObject['$ref']}.${defaultValue.split(' ').pop() as string}`;
    } else if (defaultValue) {
      return `'${defaultValue.split(' ').pop() as string}'`;
    } else if (typescriptType === 'Date') {
      return 'new Date()';
    } else if (typescriptType === 'boolean') {
      return 'false';
    } else if (typescriptType === 'number') {
      return '0';
    } else {
      return `''`;
    }
  }
  getInitialTestValue(parentTypeName: string, propertyName: string, schemaWrapperInfo: SchemaWrapperInfo): string {
    const typescriptType = this.getPropertyTypeScriptType(schemaWrapperInfo);
    const schemaObject = schemaWrapperInfo?.componentSchemaObject?.properties?.[propertyName] as SchemaObject;
    const maxLength = schemaWrapperInfo.propertySchemaObject.maxLength;
    const minLength = schemaWrapperInfo.propertySchemaObject.minLength;
    const minValue = schemaWrapperInfo.propertySchemaObject.minimum;
    const email = schemaWrapperInfo.propertySchemaObject.format?.toLowerCase() === 'email';

    const refName: string = (schemaObject as unknown as ReferenceObject)?.$ref || (schemaObject.items as unknown as ReferenceObject)?.$ref;
    const refObject = this.apiDocument.components?.schemas?.[refName] as SchemaObject;
    const defaultValue = (schemaWrapperInfo.componentSchemaObject.default || refObject?.default || (refObject?.enum || [])[0]) as string;
    if (defaultValue && refObject.enum && schemaObject.type === 'array') {
      return `[${schemaWrapperInfo.propertyReferenceObject['$ref']}.${defaultValue.split(' ').pop() as string}]`;
    } else if (defaultValue && refObject.enum) {
      return `${schemaWrapperInfo.propertyReferenceObject['$ref']}.${defaultValue.split(' ').pop() as string}`;
    } else if (refObject) {
      return schemaObject.type === 'array' ? `[]` : `undefined`;
    } else if (defaultValue) {
      return `'${defaultValue.split(' ').pop() as string}'`;
    } else if (email) {
      return `'${lodash.kebabCase(parentTypeName)}@email.org'`;
    } else if (typescriptType === 'Date') {
      return 'new Date()';
    } else if (typescriptType === 'boolean') {
      return 'false';
    } else if (typescriptType === 'number' && schemaObject.type === 'array') {
      return minValue ? `[${minValue}]` : '[0]';
    } else if (schemaObject.type === 'array') {
      return defaultValue ? `[${defaultValue}]` : '[]';
    } else if (typescriptType === 'number') {
      return minValue ? `${minValue}` : '0';
    } else {
      let retValue = lodash.snakeCase(propertyName).toUpperCase();
      while (minLength && retValue.length < minLength) {
        retValue = `${retValue}_${retValue}`;
      }
      return `'${maxLength ? retValue.substring(0, maxLength) : retValue}'`;
    }
  }

  public convertArrayObjectToReferencePropertyType(
    parentTypeName: string,
    propertyName: string,
    schemaWrapperInfo: SchemaWrapperInfo,
  ): IReferenceProperty {
    const refProperty = {
      ...this.convertReferenceObjectToPropertyType(parentTypeName, propertyName, schemaWrapperInfo),
      isArray: true,
    };
    refProperty.isEnumAndArray = refProperty.isEnum && refProperty.isArray;
    return refProperty;
  }

  public convertReferenceObjectToPropertyType(
    parentTypeName: string,
    propertyName: string,
    schemaWrapperInfo: SchemaWrapperInfo,
  ): IReferenceProperty {
    const propertySchema: SchemaObject = this.apiDocument.components?.schemas?.[this.parseRef(schemaWrapperInfo)] as SchemaObject;
    const refSchema = schemaWrapperInfo?.componentSchemaObject?.properties?.[propertyName] as SchemaObject;
    const required = this.getIsRequired(propertyName, schemaWrapperInfo);
    const validatorCount = this.getValidatorCount(propertyName, schemaWrapperInfo);
    const initialValue = this.options.genAngularFormGroupsWithDefaultValues
      ? this.getInitialValue(propertyName, schemaWrapperInfo)
      : 'undefined';
    const initialTestValue = this.getInitialTestValue(parentTypeName, propertyName, schemaWrapperInfo);
    const typeName = this.parseRef(schemaWrapperInfo);
    return {
      required,
      name: propertyName,
      isSameAsParentTypescriptType: parentTypeName.toLowerCase() === typeName.toLowerCase(),
      initialValue,
      initialTestValue,
      snakeCaseName: lodash.snakeCase(propertyName).toUpperCase(),
      referenceTypeName: typeName,
      typeScriptType: typeName,
      isArray: false,
      isEnum: (propertySchema?.enum ?? []).length > 0,
      isEnumAndArray: false,
      hasValidators: validatorCount > 0,
      hasMultipleValidators: validatorCount > 1,
      maxLength: refSchema?.maxLength,
      minLength: refSchema?.minLength,
      maximum: refSchema?.maximum,
      minimum: refSchema?.minimum,
      minItems: refSchema?.minItems,
      maxItems: refSchema?.maxItems,
    };
  }
  getValidatorCount(propertyName: string, schemaWrapperInfo: SchemaWrapperInfo): number {
    const required = this.getIsRequired(propertyName, schemaWrapperInfo);
    const email = schemaWrapperInfo.propertySchemaObject.format?.toLowerCase() === 'email' || false;
    const uri = schemaWrapperInfo.propertySchemaObject.format?.toLowerCase() === 'uri' || false;
    return (
      +required +
      +email +
      +uri +
      +this.convertValidator(schemaWrapperInfo.propertySchemaObject.maxLength) +
      +this.convertValidator(schemaWrapperInfo.propertySchemaObject.minLength) +
      +this.convertValidator(schemaWrapperInfo.propertySchemaObject.maximum) +
      +this.convertValidator(schemaWrapperInfo.propertySchemaObject.minimum) +
      +this.convertValidator(schemaWrapperInfo.propertySchemaObject.maxItems) +
      +this.convertValidator(schemaWrapperInfo.propertySchemaObject.minItems) +
      +this.convertValidator(schemaWrapperInfo.propertySchemaObject.pattern)
    );
  }

  public getPropertyTypeScriptType(schemaWrapperInfo: SchemaWrapperInfo): string {
    if (schemaWrapperInfo.propertySchemaObject.type === 'array' && schemaWrapperInfo.propertySchemaObject.items) {
      return this.getItemsTypeScriptType(schemaWrapperInfo.propertySchemaObject.items as SchemaObject);
    } else if (schemaWrapperInfo.propertySchemaObject.type === 'integer' && schemaWrapperInfo.propertySchemaObject.enum) {
      return 'string | number';
    } else if (schemaWrapperInfo.propertySchemaObject.type === 'integer') {
      return 'number';
    } else if (schemaWrapperInfo.propertySchemaObject.format === 'date' || schemaWrapperInfo.propertySchemaObject.format === 'date-time') {
      return 'Date';
    }
    return (schemaWrapperInfo.propertySchemaObject.type as string) ?? 'string';
  }

  private getItemsTypeScriptType(items?: SchemaObject): string {
    if (items?.type === 'array') {
      return `${this.getItemsTypeScriptType(items.items as SchemaObject)}[]`;
    }
    return items?.type === 'integer' ? 'number' : ((items?.type as string) ?? 'unknown');
  }

  public parseRef(schemaWrapperInfo: SchemaWrapperInfo): string {
    let regexResult: RegExpExecArray;
    let result: string | null = null;
    if (
      schemaWrapperInfo.propertyReferenceObject.$ref &&
      // tslint:disable-next-line: no-conditional-assignment
      (regexResult = this.endAlphaNumRegex.exec(schemaWrapperInfo.propertyReferenceObject.$ref) as RegExpExecArray) // NOSONAR
    ) {
      schemaWrapperInfo.propertyReferenceObject.$ref = regexResult[0];
      result = schemaWrapperInfo.propertyReferenceObject.$ref;
    }
    return result || 'unknown';
  }

  public getImportTypes(entityName: string, schemaWrapperInfo: SchemaWrapperInfo): IImportType[] {
    const schemaProperties =
      ((this.apiDocument.components?.schemas ?? { [entityName]: { properties: {} } })[entityName] as SchemaObject).properties ?? {};

    const properties = Object.keys(schemaProperties).map((key) => ({
      key,
      ...schemaProperties[key],
      $ref: (schemaProperties[key] as ReferenceObject).$ref,
      items: (schemaProperties[key] as SchemaObject).items || {},
      type: (schemaProperties[key] as SchemaObject).type,
    }));
    return schemaWrapperInfo.referenceProperties
      .map((t) => t.referenceTypeName)
      .filter((value, index, array) => array.indexOf(value) === index)
      .map((value): IImportType => {
        const refSchema = this.apiDocument.components?.schemas?.[value] as SchemaObject;
        const props = properties.filter((t) => (t.items as ReferenceObject).$ref === value || t.$ref === value);
        return {
          name: value,
          kebabCasedTypeName: lodash.kebabCase(value),
          isEnum: (refSchema?.enum ?? []).length > 0,
          areAllArrays: props.every((val) => val.type === 'array'),
          hasArrays: props.some((val) => val.type === 'array'),
          isSelfReferencing: entityName === value,
        };
      });
  }

  public getIsRequired(propertyName: string, schemaWrapperInfo: SchemaWrapperInfo): boolean {
    return (
      ((schemaWrapperInfo.componentSchemaObject.required ?? []).includes(propertyName) ||
        ((schemaWrapperInfo.propertySchemaObject as { nullable?: boolean; }).nullable === undefined
          ? false
          : !(schemaWrapperInfo.propertySchemaObject as { nullable?: boolean; }).nullable)) &&
      propertyName !== 'id'
    );
  }
}
