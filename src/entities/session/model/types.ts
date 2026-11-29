/** The signed-in driver, as the login endpoint returns it (and as it is saved on the device). */

export interface Driver {
  id: string;
  name: string;
}

export interface DispatchContact {
  name: string;
  phone: string;
}

export interface Session {
  token: string;
  driver: Driver;
  dispatch: DispatchContact;
}
