// Application errors: a status code and a message for the API envelope. No dependencies, so the pure engines and
// their unit tests can use them without a database.
export class AppError extends Error{constructor(status,message,details=null){super(message);this.status=status;this.details=details;}}
export const fail=(message,status=422,details=null)=>{throw new AppError(status,message,details);};
