export interface ZipCodeAddress {
  zipCode: string;
  street: string;
  neighborhood: string;
  city: string;
  state: string;
}

export interface ZipCodeProvider {
  lookup(zipCode: string): Promise<ZipCodeAddress | null>;
}
