interface ProviderClient {
  // Resolves on success. Rejects with either:
  //  - { retryable: true }  (e.g. 429, 500, timeout — safe to retry)
  //  - { retryable: false } (e.g. 400 invalid recipient — do not retry)
  send(message: EmailMessage): Promise<void>;
}

interface EmailMessage {
  id: string;            // unique per logical send, provided by the caller
  to: string;
  from: string;
  subject: string;
  accountId: string;     // the customer account this message belongs to
}

interface DispatcherClient {
    enqueue(message: EmailMessage): void;
}

class Dispatcher implements DispatcherClient {
    
    private callBackResponses: Array<(response: { message: string; status: number }) => void> = [];
    private failureCallbacks: Array<(response: { message: string; status: number, errorMessage: Error }) => void> = [];


    maxConcurrency: number;
    maxPerAccountSecond: number;
    maxRetries: number;
    retriable: boolean;
    messageStatus: string;
   
    constructor() {
        this.maxConcurrency = 5;
        this.maxPerAccountSecond = 2;
        this.maxRetries = 3;
        this.retriable = false;
        this.messageStatus = "";
    }

    onSuccess(cb: (response: { message: string; status: number }) => void): void {
        this.callBackResponses.push(cb);
    }

    onFailure(cb: (response: { message: string, status: number, errorMessage: Error }) => void): void {
        this.failureCallbacks.push(cb);
    }

    retryEmail(retriable: boolean, maxRetries: number, message: EmailMessage) {
        if (!retriable || maxRetries <= 0) {
            return;
        }

        this.enqueue(message);
    }

    validateRateLimit(emailMessage: EmailMessage, maxPerAccountSecond: number): boolean {
       if (emailMessage.accountId && maxPerAccountSecond > 2)
            this.messageStatus = "WAIT";

       return false;

    }
    
    enqueue(message: EmailMessage) {

        try {
            this.retriable = true;
            if (this.validateRateLimit(message, this.maxPerAccountSecond)) {
                this.messageStatus = "WAIT";
                return;
            }

            if (this.retriable && this.maxRetries > 0) {
                this.retryEmail(this.retriable, this.maxRetries, message);
            } else {
                this.messageStatus = "FAILED";
                for (const cb of this.failureCallbacks) {
                    cb({
                        message: "cannot send the message",
                        status: 500,
                        errorMessage: new Error("Max retries exceeded")
                    });
                }
            }

            this.messageStatus = "SENT";
            for (const cb of this.callBackResponses) {
                cb({
                    message: "message sent successfully",
                    status: 200
                });
            }

        } catch (error) {
            this.retriable = false;
            for (const cb of this.failureCallbacks) {
                cb({
                    message: "cannot send the message",
                    status: 500,
                    errorMessage: error as Error
                });
            }
        }

    }
}