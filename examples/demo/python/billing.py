from abc import ABC, abstractmethod


class PaymentGateway(ABC):
    @abstractmethod
    def charge(self, amount: int) -> bool: ...


class StripeGateway(PaymentGateway):
    def __init__(self, client: "HttpClient"):
        self.client = client

    def charge(self, amount: int) -> bool:
        return True


class HttpClient:
    def get(self, url): ...


class ChargeCustomerUseCase:
    def __init__(self, gateway: PaymentGateway):
        self.gateway = gateway

    def execute(self, amount: int):
        return self.gateway.charge(amount)
