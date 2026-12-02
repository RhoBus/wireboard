package demo.domain

class GetUserUseCase @Inject constructor(private val repo: IUserRepository) {
    suspend operator fun invoke(id: String) = repo.getUserById(id)
}
