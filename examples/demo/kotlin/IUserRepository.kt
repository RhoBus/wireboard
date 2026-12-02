package demo.domain

interface IUserRepository {
    suspend fun getUserById(id: String): User
    suspend fun saveUser(user: User)
}
