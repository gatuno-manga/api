import {
	ValidationOptions,
	isObject,
	registerDecorator,
} from 'class-validator';

/**
 * Checks that the value is a plain object whose values are all strings.
 * `@IsString({ each: true })` cannot do it: `each` only walks arrays, sets and
 * maps.
 */
export function IsStringRecord(validationOptions?: ValidationOptions) {
	return (target: object, propertyName: string) => {
		registerDecorator({
			name: 'isStringRecord',
			target: target.constructor,
			propertyName,
			options: validationOptions,
			validator: {
				validate: (value: unknown) =>
					isObject(value) &&
					Object.values(value).every(
						(item) => typeof item === 'string',
					),
				defaultMessage: () =>
					'$property must be an object with string values',
			},
		});
	};
}
