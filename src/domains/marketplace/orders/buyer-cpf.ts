import { isValidCpf, normalizeCpf } from '@/shared/validators/cpf';
import { ValidationError } from '@/shared/errors/http-errors';

const cpfError = (message: string) => new ValidationError([{ field: 'cpf', message }]);

export function cpfToSave(currentCpf: string | null, informed: string | undefined): string | null {
  if (currentCpf !== null) return null;
  if (!informed) throw cpfError('Informe o CPF.');
  if (!isValidCpf(informed)) throw cpfError('CPF inválido.');
  return normalizeCpf(informed);
}
